using System.Collections.Concurrent;
using InfoTrack.Api.Models;

namespace InfoTrack.Api.Repositories;

/// <summary>
/// Development/Test in-memory repository seeded identically to database/02_dml_seed_data.sql.
/// Allows testing the full Android <-> .NET 10 API flow before an Oracle instance is attached.
/// </summary>
public sealed class InMemoryFieldRepository : IFieldRepository
{
    private readonly List<DropdownItemDto> _dropdowns =
    [
        // Level 1: Layers
        new() { Id = 100, ParentId = null, LevelNo = 1, Code = "LAYER_POLE", Name = "Pole", Description = "Utility pole infrastructure", SortOrder = 10, SpareStr1 = "OVERHEAD", SpareNum1 = 1.0m },
        new() { Id = 200, ParentId = null, LevelNo = 1, Code = "LAYER_MANHOLE", Name = "Manhole", Description = "Underground access manhole", SortOrder = 20, SpareStr1 = "UNDERGROUND", SpareNum1 = 1.2m },
        new() { Id = 300, ParentId = null, LevelNo = 1, Code = "LAYER_CABINET", Name = "Street Cabinet", Description = "Distribution street cabinet", SortOrder = 30, SpareStr1 = "SURFACE", SpareNum1 = 1.5m },
        new() { Id = 400, ParentId = null, LevelNo = 1, Code = "LAYER_CABLE", Name = "Cable", Description = "Fiber or copper cable span", SortOrder = 40, SpareStr1 = "LINE", SpareNum1 = 1.1m },

        // Level 2: Pole (2-level branch)
        new() { Id = 101, ParentId = 100, LevelNo = 2, Code = "POLE_LEANING", Name = "Leaning Pole", Description = "Pole tilted beyond safe tolerance", SortOrder = 10, DefaultUnitCost = 450.00m, SpareStr1 = "HIGH_PRIORITY", SpareNum1 = 4.0m, SpareFlag1 = true },
        new() { Id = 102, ParentId = 100, LevelNo = 2, Code = "POLE_BROKEN_CROSSARM", Name = "Broken Crossarm", Description = "Damaged or detached crossarm bracket", SortOrder = 20, DefaultUnitCost = 280.00m, SpareStr1 = "MEDIUM_PRIORITY", SpareNum1 = 2.5m, SpareFlag1 = false },
        new() { Id = 103, ParentId = 100, LevelNo = 2, Code = "POLE_CORRODED_BASE", Name = "Corroded Base", Description = "Severe rust or rot at ground line", SortOrder = 30, DefaultUnitCost = 620.00m, SpareStr1 = "HIGH_PRIORITY", SpareNum1 = 5.0m, SpareFlag1 = true },

        // Level 2: Manhole (2-level branch)
        new() { Id = 201, ParentId = 200, LevelNo = 2, Code = "MH_NO_COVER", Name = "No Cover", Description = "Missing manhole cover - immediate safety hazard", SortOrder = 10, DefaultUnitCost = 350.00m, SpareStr1 = "CRITICAL", SpareNum1 = 1.5m, SpareFlag1 = true },
        new() { Id = 202, ParentId = 200, LevelNo = 2, Code = "MH_BROKEN_COVER", Name = "Broken Cover", Description = "Cracked or shattered manhole cover", SortOrder = 20, DefaultUnitCost = 320.00m, SpareStr1 = "HIGH_PRIORITY", SpareNum1 = 1.5m, SpareFlag1 = true },
        new() { Id = 203, ParentId = 200, LevelNo = 2, Code = "MH_FLOODED", Name = "Flooded Chamber", Description = "Standing water inside chamber requiring pumping", SortOrder = 30, DefaultUnitCost = 190.00m, SpareStr1 = "MEDIUM_PRIORITY", SpareNum1 = 2.0m, SpareFlag1 = false },

        // Level 2: Street Cabinet (3-level branch)
        new() { Id = 301, ParentId = 300, LevelNo = 2, Code = "CAB_DOOR_DAMAGE", Name = "Door Damage", Description = "Physical damage to cabinet access door", SortOrder = 10, SpareStr1 = "ENCLOSURE" },
        new() { Id = 302, ParentId = 300, LevelNo = 2, Code = "CAB_POWER_ISSUE", Name = "Power / Cooling Issue", Description = "Electrical or ventilation fault", SortOrder = 20, SpareStr1 = "ELECTRICAL" },

        // Level 3: Street Cabinet -> Door Damage
        new() { Id = 3011, ParentId = 301, LevelNo = 3, Code = "CAB_DOOR_HINGE", Name = "Hinge Broken", Description = "Door hinge snapped or detached", SortOrder = 10, DefaultUnitCost = 140.00m, SpareStr1 = "HARDWARE", SpareNum1 = 1.0m },
        new() { Id = 3012, ParentId = 301, LevelNo = 3, Code = "CAB_DOOR_LOCK", Name = "Lock Missing / Tampered", Description = "Security lock damaged or missing", SortOrder = 20, DefaultUnitCost = 95.00m, SpareStr1 = "SECURITY", SpareNum1 = 0.5m },
        new() { Id = 3013, ParentId = 301, LevelNo = 3, Code = "CAB_DOOR_PANEL", Name = "Panel Bent / Impact", Description = "Vehicle impact or bent door frame", SortOrder = 30, DefaultUnitCost = 520.00m, SpareStr1 = "STRUCTURAL", SpareNum1 = 4.0m },

        // Level 3: Street Cabinet -> Power / Cooling Issue
        new() { Id = 3021, ParentId = 302, LevelNo = 3, Code = "CAB_FAN_FAIL", Name = "Cooling Fan Failed", Description = "Cabinet exhaust fan not spinning", SortOrder = 10, DefaultUnitCost = 175.00m, SpareStr1 = "COOLING", SpareNum1 = 1.5m },
        new() { Id = 3022, ParentId = 302, LevelNo = 3, Code = "CAB_BREAKER_TRIP", Name = "Breaker Tripped", Description = "Main breaker repeatedly tripping", SortOrder = 20, DefaultUnitCost = 210.00m, SpareStr1 = "ELECTRICAL", SpareNum1 = 2.0m },

        // Level 2: Cable (3-level branch)
        new() { Id = 401, ParentId = 400, LevelNo = 2, Code = "CABLE_OVERHEAD", Name = "Overhead Line", Description = "Aerial cable span issue", SortOrder = 10, SpareStr1 = "AERIAL" },
        new() { Id = 402, ParentId = 400, LevelNo = 2, Code = "CABLE_UNDERGROUND", Name = "Underground Conduit", Description = "Buried duct or cable damage", SortOrder = 20, SpareStr1 = "DUCT" },

        // Level 3: Cable -> Overhead Line & Underground Conduit
        new() { Id = 4011, ParentId = 401, LevelNo = 3, Code = "CABLE_OH_SAG", Name = "Low Sag Clearance", Description = "Cable hanging below safe road clearance", SortOrder = 10, DefaultUnitCost = 310.00m, SpareStr1 = "SAFETY", SpareNum1 = 2.5m },
        new() { Id = 4012, ParentId = 401, LevelNo = 3, Code = "CABLE_OH_JACKET", Name = "Outer Jacket Torn", Description = "Damaged cable sheath exposed to weather", SortOrder = 20, DefaultUnitCost = 240.00m, SpareStr1 = "SPLICE", SpareNum1 = 2.0m },
        new() { Id = 4021, ParentId = 402, LevelNo = 3, Code = "CABLE_UG_EXPOSED", Name = "Exposed Conduit", Description = "Erosion or excavation exposed buried duct", SortOrder = 10, DefaultUnitCost = 480.00m, SpareStr1 = "CIVIL", SpareNum1 = 4.0m },
    ];

    private readonly List<AppConfigEntryDto> _configs =
    [
        new() { ConfigKey = "AUTH_ENABLED", ConfigValue = "false", ValueType = "BOOL", Category = "AUTH", Description = "Enable LDAP + SMS authentication." },
        new() { ConfigKey = "AUTH_SESSION_VALIDITY_HOURS", ConfigValue = "16", ValueType = "INT", Category = "AUTH", Description = "Session validity period in hours." },
        new() { ConfigKey = "AUTH_SMS_OTP_EXPIRY_MINUTES", ConfigValue = "5", ValueType = "INT", Category = "AUTH", Description = "SMS OTP expiry in minutes." },
        new() { ConfigKey = "AUTH_MAX_OTP_ATTEMPTS", ConfigValue = "5", ValueType = "INT", Category = "AUTH", Description = "Max failed SMS OTP attempts." },
        new() { ConfigKey = "PHOTO_RETENTION_DAYS", ConfigValue = "30", ValueType = "INT", Category = "PHOTO", Description = "Days to retain local photos on device." },
        new() { ConfigKey = "PHOTO_QUALITY_LEVEL", ConfigValue = "BALANCED", ValueType = "STRING", Category = "PHOTO", Description = "Photo quality level: MAXIMUM, HIGH, BALANCED, COMPACT." },
        new() { ConfigKey = "CAMERA_AF_TIMEOUT_MS", ConfigValue = "900", ValueType = "INT", Category = "PHOTO", Description = "Max wait time in ms for shutter autofocus lock." },
        new() { ConfigKey = "GPS_REQUIRED_ACCURACY_METERS", ConfigValue = "15.0", ValueType = "DECIMAL", Category = "GPS", Description = "Required horizontal GPS accuracy in meters." },
        new() { ConfigKey = "GPS_BLOCK_ON_POOR_ACCURACY", ConfigValue = "false", ValueType = "BOOL", Category = "GPS", Description = "Strictly block photo capture if GPS accuracy exceeds threshold." },
        new() { ConfigKey = "GPS_BREADCRUMB_INTERVAL_SECONDS", ConfigValue = "10", ValueType = "INT", Category = "GPS", Description = "Interval in seconds to cache accurate GPS fixes locally." },
        new() { ConfigKey = "GPS_LIVE_FRESHNESS_SECONDS", ConfigValue = "30", ValueType = "INT", Category = "GPS", Description = "Live GPS freshness cutoff in seconds." },
        new() { ConfigKey = "GPS_BREADCRUMB_RETENTION_MINUTES", ConfigValue = "60", ValueType = "INT", Category = "GPS", Description = "Local SQLite GPS breadcrumb retention in minutes." },
        new() { ConfigKey = "GPS_CACHE_FALLBACK_ENABLED", ConfigValue = "true", ValueType = "BOOL", Category = "GPS", Description = "Enable cached last-good GPS fallback when live GPS is unavailable." },
        new() { ConfigKey = "GPS_CACHE_MAX_AGE_MINUTES", ConfigValue = "15", ValueType = "INT", Category = "GPS", Description = "Max age in minutes for cached last-good GPS fallback." },
        new() { ConfigKey = "GPS_RECOVERY_ENABLED", ConfigValue = "true", ValueType = "BOOL", Category = "GPS", Description = "Enable attaching recovered GPS fix to recent cached/no-GPS records." },
        new() { ConfigKey = "GPS_RECOVERY_WINDOW_MINUTES", ConfigValue = "10", ValueType = "INT", Category = "GPS", Description = "Window in minutes to attach recovered GPS fix." },
        new() { ConfigKey = "SYNC_MIN_NETWORK_TYPE", ConfigValue = "CELLULAR_4G", ValueType = "STRING", Category = "SYNC", Description = "Minimum network type for background sync." },
        new() { ConfigKey = "SYNC_REQUIRE_VALIDATED_INTERNET", ConfigValue = "true", ValueType = "BOOL", Category = "SYNC", Description = "Require validated internet for background sync." },
        new() { ConfigKey = "SYNC_MIN_SIGNAL_LEVEL", ConfigValue = "2", ValueType = "INT", Category = "SYNC", Description = "Minimum signal bars (0..4) for background sync." },
        new() { ConfigKey = "SYNC_MIN_DOWNSTREAM_KBPS", ConfigValue = "500", ValueType = "INT", Category = "SYNC", Description = "Minimum downstream bandwidth (Kbps) for background sync." },
        new() { ConfigKey = "SYNC_MIN_UPSTREAM_KBPS", ConfigValue = "250", ValueType = "INT", Category = "SYNC", Description = "Minimum upstream bandwidth (Kbps) for background sync." },
        new() { ConfigKey = "SYNC_INTERVAL_MINUTES", ConfigValue = "15", ValueType = "INT", Category = "SYNC", Description = "Background sync interval in minutes." },
        new() { ConfigKey = "SYNC_MIN_PERIODIC_INTERVAL_MINUTES", ConfigValue = "15", ValueType = "INT", Category = "SYNC", Description = "Minimum periodic background sync interval clamp in minutes." },
        new() { ConfigKey = "HTTP_CONNECT_TIMEOUT_MS", ConfigValue = "8000", ValueType = "INT", Category = "NETWORK", Description = "HTTP connect timeout in ms." },
        new() { ConfigKey = "HTTP_READ_TIMEOUT_MS", ConfigValue = "15000", ValueType = "INT", Category = "NETWORK", Description = "HTTP read timeout in ms." },
        new() { ConfigKey = "MAP_TILE_URL_TEMPLATE", ConfigValue = "https://tile.openstreetmap.org/{z}/{x}/{y}.png", ValueType = "STRING", Category = "MAP", Description = "Basemap XYZ tile URL template." },
        new() { ConfigKey = "MAP_DEFAULT_CENTER_LAT", ConfigValue = "39.9208", ValueType = "DECIMAL", Category = "MAP", Description = "Default map center latitude." },
        new() { ConfigKey = "MAP_DEFAULT_CENTER_LON", ConfigValue = "32.8541", ValueType = "DECIMAL", Category = "MAP", Description = "Default map center longitude." },
        new() { ConfigKey = "FILE_UPLOAD_ENABLED", ConfigValue = "false", ValueType = "BOOL", Category = "UPLOAD", Description = "Upload photo binaries to fileupload API (disabled in v1)." },
        new() { ConfigKey = "FILE_UPLOAD_API_URL", ConfigValue = "https://files.example.local/api/v1/fileupload", ValueType = "STRING", Category = "UPLOAD", Description = "External fileupload API endpoint URL." },
        new() { ConfigKey = "SHOW_DEBUG_TABS", ConfigValue = "false", ValueType = "BOOL", Category = "DEBUG", Description = "Global default for GNSS & Network telemetry tabs." },
        new() { ConfigKey = "TELEMETRY_ENABLED", ConfigValue = "true", ValueType = "BOOL", Category = "TELEMETRY", Description = "Enable Android telemetry." },
        new() { ConfigKey = "TELEMETRY_MIN_LOG_LEVEL", ConfigValue = "INFO", ValueType = "STRING", Category = "TELEMETRY", Description = "Minimum operational log level." },
        new() { ConfigKey = "TELEMETRY_ANALYTICS_ENABLED", ConfigValue = "true", ValueType = "BOOL", Category = "TELEMETRY", Description = "Enable Layer 3 analytics." },
        new() { ConfigKey = "TELEMETRY_BATCH_SIZE", ConfigValue = "100", ValueType = "INT", Category = "TELEMETRY", Description = "Telemetry batch size." },
        new() { ConfigKey = "TELEMETRY_LOCAL_MAX_ROWS", ConfigValue = "2000", ValueType = "INT", Category = "TELEMETRY", Description = "Local SQLite telemetry ring-buffer cap." },
        new() { ConfigKey = "API_LOG_ENABLED", ConfigValue = "true", ValueType = "BOOL", Category = "TELEMETRY", Description = "Enable backend API logging." },
    ];

    private readonly ConcurrentDictionary<string, SystemLogItemDto> _systemLogs = new();

    private readonly ConcurrentDictionary<string, (FieldRecordRequestDto Request, FieldRecordResponseDto Response, bool IsDeleted)> _records = new();
    private readonly ConcurrentDictionary<string, (string Username, string Phone, string Hash, DateTimeOffset ExpiresAt, DateTimeOffset? VerifiedAt, int Attempts)> _otps = new();

    public Task<List<DropdownItemDto>> GetActiveDropdownItemsAsync(CancellationToken ct = default)
        => Task.FromResult(_dropdowns.Where(d => d.IsActive).OrderBy(d => d.LevelNo).ThenBy(d => d.SortOrder).ToList());

    public Task<List<AppConfigEntryDto>> GetAppConfigEntriesAsync(CancellationToken ct = default)
        => Task.FromResult(_configs.ToList());

    public Task<FieldRecordResponseDto> UpsertFieldRecordAsync(FieldRecordRequestDto request, string username, CancellationToken ct = default)
    {
        var resp = new FieldRecordResponseDto
        {
            RecordGuid = request.RecordGuid,
            Username = username,
            Status = "SUBMITTED",
            SyncedAtUtc = DateTimeOffset.UtcNow,
            PhotoCount = request.Photos.Count
        };
        _records[request.RecordGuid] = (request, resp, false);
        return Task.FromResult(resp);
    }

    public Task<bool> DeleteFieldRecordAsync(string recordGuid, CancellationToken ct = default)
    {
        if (_records.TryGetValue(recordGuid, out var entry) && !entry.IsDeleted)
        {
            _records[recordGuid] = (entry.Request, entry.Response, true);
            return Task.FromResult(true);
        }
        return Task.FromResult(false);
    }

    public Task<bool?> GetUserShowDebugTabsAsync(string username, CancellationToken ct = default)
        => Task.FromResult<bool?>(null);

    public Task<List<FieldRecordResponseDto>> GetRecentRecordsAsync(int limit = 50, CancellationToken ct = default)
        => Task.FromResult(_records.Values.Where(v => !v.IsDeleted).OrderByDescending(v => v.Request.CapturedAt).Take(limit).Select(v => v.Response).ToList());

    public Task SaveSmsOtpAsync(string otpId, string username, string phoneNumber, string otpHash, DateTimeOffset expiresAt, CancellationToken ct = default)
    {
        _otps[otpId] = (username, phoneNumber, otpHash, expiresAt, null, 0);
        return Task.CompletedTask;
    }

    public Task<(string OtpHash, DateTimeOffset ExpiresAt, DateTimeOffset? VerifiedAt, int AttemptCount, string PhoneNumber)?> GetSmsOtpAsync(string otpId, string username, CancellationToken ct = default)
    {
        if (_otps.TryGetValue(otpId, out var entry) && entry.Username.Equals(username, StringComparison.OrdinalIgnoreCase))
        {
            return Task.FromResult<(string, DateTimeOffset, DateTimeOffset?, int, string)?>((entry.Hash, entry.ExpiresAt, entry.VerifiedAt, entry.Attempts, entry.Phone));
        }
        return Task.FromResult<(string, DateTimeOffset, DateTimeOffset?, int, string)?>(null);
    }

    public Task MarkSmsOtpVerifiedAsync(string otpId, CancellationToken ct = default)
    {
        if (_otps.TryGetValue(otpId, out var e))
        {
            _otps[otpId] = e with { VerifiedAt = DateTimeOffset.UtcNow };
        }
        return Task.CompletedTask;
    }

    public Task IncrementOtpAttemptAsync(string otpId, CancellationToken ct = default)
    {
        if (_otps.TryGetValue(otpId, out var e))
        {
            _otps[otpId] = e with { Attempts = e.Attempts + 1 };
        }
        return Task.CompletedTask;
    }

    public Task SaveAuthSessionAsync(string sessionGuid, string username, string? displayName, string? phoneNumber, string? deviceId, DateTimeOffset expiresAt, CancellationToken ct = default)
        => Task.CompletedTask;

    public Task<List<string>> InsertSystemLogsAsync(IEnumerable<SystemLogItemDto> logs, CancellationToken ct = default)
    {
        var accepted = new List<string>();
        foreach (var log in logs)
        {
            if (string.IsNullOrWhiteSpace(log.LogGuid)) continue;
            _systemLogs.TryAdd(log.LogGuid, log);
            accepted.Add(log.LogGuid);
        }
        return Task.FromResult(accepted);
    }

    public Task<List<SystemLogItemDto>> GetRecentSystemLogsAsync(string? layer = null, string? level = null, int limit = 100, CancellationToken ct = default)
    {
        var query = _systemLogs.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(layer))
            query = query.Where(l => l.Layer.Equals(layer, StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrWhiteSpace(level))
            query = query.Where(l => l.LogLevel.Equals(level, StringComparison.OrdinalIgnoreCase));
        return Task.FromResult(query.OrderByDescending(l => l.OccurredAt).Take(Math.Clamp(limit, 1, 500)).ToList());
    }
}
