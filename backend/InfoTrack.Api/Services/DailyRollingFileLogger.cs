using System.Text;

namespace InfoTrack.Api.Services;

/// <summary>
/// Zero-dependency thread-safe daily rolling local file logger (`logs/siz-api-YYYY-MM-DD.log`).
/// Guarantees full diagnostic visibility (auth, LDAP, Oracle DB errors, FileUpload, unhandled exceptions)
/// even when Oracle DB / SIZ_SYSTEM_LOG is unreachable.
/// </summary>
public sealed class DailyRollingFileLoggerProvider : ILoggerProvider
{
    private readonly string _directory;
    private readonly LogLevel _minLevel;
    private readonly int _retainedDays;
    private readonly object _lock = new();
    private string _lastCleanupDate = string.Empty;

    public DailyRollingFileLoggerProvider(string directory, LogLevel minLevel, int retainedDays = 30)
    {
        _directory = Path.IsPathRooted(directory)
            ? directory
            : Path.Combine(Directory.GetCurrentDirectory(), directory);
        _minLevel = minLevel;
        _retainedDays = Math.Clamp(retainedDays, 1, 365);

        try
        {
            Directory.CreateDirectory(_directory);
        }
        catch
        {
            // Never crash startup if log directory cannot be created
        }
    }

    public ILogger CreateLogger(string categoryName) => new DailyRollingFileLogger(this, categoryName);

    internal bool IsEnabled(LogLevel level) => level != LogLevel.None && level >= _minLevel;

    internal void WriteLine(LogLevel level, string category, string message, Exception? exception)
    {
        var now = DateTimeOffset.Now;
        var dateStamp = now.ToString("yyyy-MM-dd");
        var filePath = Path.Combine(_directory, $"siz-api-{dateStamp}.log");

        var sb = new StringBuilder(256);
        sb.Append(now.ToString("yyyy-MM-dd HH:mm:ss.fff zzz"));
        sb.Append(" [").Append(ShortLevel(level)).Append("] ");
        sb.Append('[').Append(ShortCategory(category)).Append("] ");
        sb.AppendLine(message);

        if (exception is not null)
        {
            sb.AppendLine(exception.ToString());
        }

        lock (_lock)
        {
            try
            {
                if (!Directory.Exists(_directory))
                    Directory.CreateDirectory(_directory);

                File.AppendAllText(filePath, sb.ToString(), Encoding.UTF8);

                if (_lastCleanupDate != dateStamp)
                {
                    _lastCleanupDate = dateStamp;
                    CleanupOldFiles(now.Date.AddDays(-_retainedDays));
                }
            }
            catch
            {
                // Swallow disk I/O errors so logging never breaks API requests
            }
        }
    }

    private void CleanupOldFiles(DateTime cutoffDate)
    {
        try
        {
            foreach (var file in Directory.EnumerateFiles(_directory, "siz-api-*.log"))
            {
                var info = new FileInfo(file);
                if (info.LastWriteTime < cutoffDate)
                {
                    info.Delete();
                }
            }
        }
        catch
        {
            // Ignore cleanup errors
        }
    }

    private static string ShortLevel(LogLevel level) => level switch
    {
        LogLevel.Trace => "TRC",
        LogLevel.Debug => "DBG",
        LogLevel.Information => "INF",
        LogLevel.Warning => "WRN",
        LogLevel.Error => "ERR",
        LogLevel.Critical => "FTL",
        _ => "INF"
    };

    private static string ShortCategory(string category)
    {
        var lastDot = category.LastIndexOf('.');
        return lastDot >= 0 && lastDot < category.Length - 1 ? category[(lastDot + 1)..] : category;
    }

    public void Dispose() { }

    private sealed class DailyRollingFileLogger(DailyRollingFileLoggerProvider provider, string category) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => provider.IsEnabled(logLevel);

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;
            var msg = formatter(state, exception);
            if (string.IsNullOrEmpty(msg) && exception is null) return;
            provider.WriteLine(logLevel, category, msg, exception);
        }
    }
}

public static class DailyRollingFileLoggerExtensions
{
    public static ILoggingBuilder AddDailyRollingFileLogger(this ILoggingBuilder logging, IConfiguration configuration)
    {
        var enabled = configuration.GetValue("Logging:File:Enabled", true);
        if (!enabled) return logging;

        var dir = configuration["Logging:File:Directory"] ?? "logs";
        var retainedDays = configuration.GetValue("Logging:File:RetainedDays", 30);
        var minLevelStr = configuration["Logging:File:MinLevel"] ?? "Information";
        var minLevel = Enum.TryParse<LogLevel>(minLevelStr, ignoreCase: true, out var parsed)
            ? parsed
            : LogLevel.Information;

        logging.AddProvider(new DailyRollingFileLoggerProvider(dir, minLevel, retainedDays));
        return logging;
    }
}
