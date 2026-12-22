using System.Threading.Channels;
using InfoTrack.Api.Models;
using InfoTrack.Api.Repositories;

namespace InfoTrack.Api.Services;

/// <summary>
/// Non-blocking bounded background queue that writes .NET 10 API request and exception
/// logs into Oracle IT_SYSTEM_LOG in micro-batches so API latency is never affected.
/// </summary>
public sealed class ApiLogBackgroundQueue : BackgroundService
{
    private readonly Channel<SystemLogItemDto> _channel = Channel.CreateBounded<SystemLogItemDto>(
        new BoundedChannelOptions(2000)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = false
        });

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<ApiLogBackgroundQueue> _logger;

    public ApiLogBackgroundQueue(IServiceScopeFactory scopeFactory, ILogger<ApiLogBackgroundQueue> logger)
    {
        _scopeFactory = scopeFactory;
        _logger = logger;
    }

    public void Enqueue(SystemLogItemDto entry)
    {
        _channel.Writer.TryWrite(entry);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var batch = new List<SystemLogItemDto>(32);

        while (await _channel.Reader.WaitToReadAsync(stoppingToken))
        {
            batch.Clear();
            while (batch.Count < 32 && _channel.Reader.TryRead(out var item))
            {
                batch.Add(item);
            }

            if (batch.Count == 0) continue;

            try
            {
                using var scope = _scopeFactory.CreateScope();
                var repo = scope.ServiceProvider.GetRequiredService<IFieldRepository>();
                await repo.InsertSystemLogsAsync(batch, stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                _logger.LogError(ex,
                    "[DB_LOG_FALLBACK] Failed to persist {Count} API log entries to SIZ_SYSTEM_LOG. Events: {Events}",
                    batch.Count,
                    string.Join(", ", batch.Select(b => $"{b.Category}:{b.EventName}({b.Username})")));
            }
        }
    }
}
