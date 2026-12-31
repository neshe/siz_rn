using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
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
        new() { ConfigKey = "MAP_NEARBY_RADIUS_METERS", ConfigValue = "5000", ValueType = "INT", Category = "MAP", Description = "Radius in meters around device location to show non-deleted DB records." },
        new() { ConfigKey = "MAP_NEARBY_MAX_RECORDS", ConfigValue = "200", ValueType = "INT", Category = "MAP", Description = "Max nearby DB records returned for the map." },
        new() { ConfigKey = "MAX_MANUAL_LOCATION_DISTANCE_METERS", ConfigValue = "250", ValueType = "INT", Category = "MAP", Description = "Max distance (m) between device GPS and manually picked/drawn location (0 = unlimited)." },
        new() { ConfigKey = "FIBER_ALLOW_PHOTO_ANNOTATION", ConfigValue = "false", ValueType = "BOOL", Category = "FIBER", Description = "Allow drawing, text and field symbols on fiber photos." },
        new() { ConfigKey = "FIBER_ALLOW_GEOM_POINT", ConfigValue = "true", ValueType = "BOOL", Category = "FIBER", Description = "Allow POINT geometry on fiber enclosures." },
        new() { ConfigKey = "FIBER_ALLOW_GEOM_LINESTRING", ConfigValue = "false", ValueType = "BOOL", Category = "FIBER", Description = "Allow LINESTRING geometry on fiber enclosures." },
        new() { ConfigKey = "FIBER_ALLOW_GEOM_POLYGON", ConfigValue = "false", ValueType = "BOOL", Category = "FIBER", Description = "Allow POLYGON geometry on fiber enclosures." },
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

    public async Task<(bool Deleted, bool Forbidden, string? OwnerUsername)> DeleteFieldRecordAsync(
        string recordGuid,
        string requestingUsername,
        CancellationToken ct = default)
    {
        if (_records.TryGetValue(recordGuid, out var entry) && !entry.IsDeleted)
        {
            var owner = entry.Response.Username;
            var isOwner = string.Equals(owner, requestingUsername, StringComparison.OrdinalIgnoreCase);
            if (!isOwner)
            {
                var access = await GetUserAccessProfileAsync(requestingUsername, ct);
                var adminInScope = access.CanDeleteAnyInScope &&
                    (!entry.Request.OrgUnitId.HasValue || access.AllowedOrgUnitIds.Count == 0 || access.AllowedOrgUnitIds.Contains(entry.Request.OrgUnitId.Value));
                if (!adminInScope)
                {
                    return (false, true, owner);
                }
            }
            _records[recordGuid] = (entry.Request, entry.Response, true);
            return (true, false, owner);
        }
        return (false, false, null);
    }

    private readonly List<TaskTypeDto> _taskTypes =
    [
        new() { Id = 1, Code = "IS_EMRI", Name = "İş Emri", ColorHex = "#0284C7", IconCode = "FAULT_WRENCH", SortOrder = 10 },
        new() { Id = 2, Code = "BILGI", Name = "Bilgi", ColorHex = "#10B981", IconCode = "INFO_CIRCLE", SortOrder = 20 },
    ];

    private readonly List<TaskDefinitionDto> _tasks =
    [
        new()
        {
            Id = 1001, TaskTypeId = 1, TaskTypeCode = "IS_EMRI", TaskTypeName = "İş Emri", TaskTypeColorHex = "#0284C7", TaskTypeIconCode = "FAULT_WRENCH",
            Code = "TASK_INFRA_FAULT", Name = "Altyapı Arıza İş Emri",
            Description = "Kademeli katman/arıza seçimi, öncelik ve saha numarası.",
            MinPhotoCount = 1, ShowAmountCost = true, SortOrder = 10,
            Fields =
            [
                new() { Id = 10011, TaskId = 1001, Code = "FAULT_TREE", Label = "Katman ve Arıza", FieldType = "CASCADING_DROPDOWN", SortOrder = 10, IsRequired = true },
                new() { Id = 10012, TaskId = 1001, Code = "ASSET_CODE", Label = "Direk / Ekipman No", FieldType = "TEXT", SortOrder = 20, Placeholder = "Örn: DRK-4021" },
                new() { Id = 10013, TaskId = 1001, Code = "PRIORITY", Label = "Aciliyet", FieldType = "RADIO", SortOrder = 30, IsRequired = true, DefaultValue = "Orta", OptionsJson = "[\"Düşük\",\"Orta\",\"Acil\"]" },
                new() { Id = 10014, TaskId = 1001, Code = "URGENT_REASON", Label = "Acil Müdahale Nedeni", FieldType = "TEXT", SortOrder = 40, IsRequired = true, Placeholder = "Aciliyet sebebini yazın...", ParentFieldId = 10013, VisibleWhenValue = "Acil" },
            ]
        },
        new()
        {
            Id = 1002, TaskTypeId = 1, TaskTypeCode = "IS_EMRI", TaskTypeName = "İş Emri", TaskTypeColorHex = "#0284C7", TaskTypeIconCode = "FAULT_WRENCH",
            Code = "TASK_CABINET_AUDIT", Name = "Saha Dolabı Denetimi",
            Description = "3 radyo kontrolü, bakım tarihi ve dolap seri numarası.",
            MinPhotoCount = 2, ShowAmountCost = false, SortOrder = 20,
            Fields =
            [
                new() { Id = 10021, TaskId = 1002, Code = "DOOR_STATUS", Label = "Kapak Durumu", FieldType = "RADIO", SortOrder = 10, IsRequired = true, DefaultValue = "Sağlam", OptionsJson = "[\"Sağlam\",\"Hasarlı\",\"Eksik\"]" },
                new() { Id = 10022, TaskId = 1002, Code = "LOCK_STATUS", Label = "Kilit Durumu", FieldType = "RADIO", SortOrder = 20, IsRequired = true, DefaultValue = "Kilitli", OptionsJson = "[\"Kilitli\",\"Bozuk\",\"Yok\"]" },
                new() { Id = 10023, TaskId = 1002, Code = "POWER_STATUS", Label = "Enerji / Fan Durumu", FieldType = "RADIO", SortOrder = 30, IsRequired = true, DefaultValue = "Normal", OptionsJson = "[\"Normal\",\"Arızalı\",\"Kesik\"]" },
                new() { Id = 10024, TaskId = 1002, Code = "CABINET_NO", Label = "Dolap Seri No", FieldType = "TEXT", SortOrder = 40, IsRequired = true, Placeholder = "Örn: CAB-06-112" },
                new() { Id = 10025, TaskId = 1002, Code = "NEXT_CHECK_DATE", Label = "Sonraki Kontrol Tarihi", FieldType = "DATE", SortOrder = 50, Placeholder = "YYYY-AA-GG" },
            ]
        },
        new()
        {
            Id = 1003, TaskTypeId = 2, TaskTypeCode = "BILGI", TaskTypeName = "Bilgi", TaskTypeColorHex = "#10B981", TaskTypeIconCode = "INFO_CIRCLE",
            Code = "TASK_QUICK_INFO", Name = "Hızlı Saha Bilgi Girişi",
            Description = "Serbest başlık, bilgi türü, ölçüm değeri ve acil takip.",
            MinPhotoCount = 1, ShowAmountCost = false, SortOrder = 30,
            Fields =
            [
                new() { Id = 10031, TaskId = 1003, Code = "INFO_TITLE", Label = "Bilgi Başlığı", FieldType = "TEXT", SortOrder = 10, IsRequired = true, Placeholder = "Kısa başlık girin..." },
                new() { Id = 10032, TaskId = 1003, Code = "INFO_CATEGORY", Label = "Bilgi Türü", FieldType = "DROPDOWN", SortOrder = 20, IsRequired = true, OptionsJson = "[\"Kazı Çalışması\",\"Yeni Yapı\",\"Engel / Risk\",\"Diğer\"]" },
                new() { Id = 10033, TaskId = 1003, Code = "OTHER_DETAIL", Label = "Diğer Açıklama", FieldType = "TEXT", SortOrder = 25, IsRequired = true, Placeholder = "Detay yazın...", ParentFieldId = 10032, VisibleWhenValue = "Diğer" },
                new() { Id = 10034, TaskId = 1003, Code = "MEASURE_VAL", Label = "Ölçüm / Mesafe", FieldType = "NUMBER", SortOrder = 30, Placeholder = "0", UnitLabel = "m" },
                new() { Id = 10035, TaskId = 1003, Code = "NEEDS_FOLLOWUP", Label = "Takip Gerektiriyor", FieldType = "CHECKBOX", SortOrder = 40, DefaultValue = "false" },
            ]
        }
    ];

    public Task<List<TaskTypeDto>> GetTaskTypesAsync(CancellationToken ct = default)
        => Task.FromResult(_taskTypes.OrderBy(t => t.SortOrder).ToList());

    private readonly List<RecordStatusDto> _recordStatuses =
    [
        new() { Code = "ACIK", Name = "Açık", ColorHex = "#0284C7", IncludeInMobileSync = true, SortOrder = 10 },
        new() { Code = "ISLEMDE", Name = "İşlemde", ColorHex = "#F59E0B", IncludeInMobileSync = true, SortOrder = 20 },
        new() { Code = "TAMAMLANDI", Name = "Tamamlandı", ColorHex = "#10B981", IncludeInMobileSync = false, SortOrder = 30 },
        new() { Code = "IPTAL", Name = "İptal", ColorHex = "#EF4444", IncludeInMobileSync = false, SortOrder = 40 },
    ];

    private bool IsIncludedInMobileSync(string? statusCode)
    {
        var code = string.IsNullOrWhiteSpace(statusCode) ? "ACIK" : statusCode.Trim().ToUpperInvariant();
        var match = _recordStatuses.FirstOrDefault(s => string.Equals(s.Code, code, StringComparison.OrdinalIgnoreCase));
        return match?.IncludeInMobileSync ?? true;
    }

    public Task<List<RecordStatusDto>> GetRecordStatusesAsync(CancellationToken ct = default)
        => Task.FromResult(_recordStatuses.Where(s => s.IsActive).OrderBy(s => s.SortOrder).ToList());

    public Task<List<RecordStatusDto>> GetAllRecordStatusesAsync(CancellationToken ct = default)
        => Task.FromResult(_recordStatuses.OrderBy(s => s.SortOrder).ToList());

    public Task UpsertRecordStatusAsync(RecordStatusDto status, CancellationToken ct = default)
    {
        var code = string.IsNullOrWhiteSpace(status.Code) ? "ACIK" : status.Code.Trim().ToUpperInvariant();
        status.Code = code;
        var idx = _recordStatuses.FindIndex(s => string.Equals(s.Code, code, StringComparison.OrdinalIgnoreCase));
        if (idx >= 0) _recordStatuses[idx] = status; else _recordStatuses.Add(status);
        return Task.CompletedTask;
    }

    public async Task<string> UpdateRecordStatusAsync(string recordGuid, string requestingUsername, string recordStatus, CancellationToken ct = default)
    {
        var access = await GetUserAccessProfileAsync(requestingUsername, ct);
        if (!access.CanChangeRecordStatus) return "FORBIDDEN";
        if (!_records.TryGetValue(recordGuid, out var entry) || entry.IsDeleted) return "NOT_FOUND";
        entry.Request.RecordStatus = recordStatus.Trim().ToUpperInvariant();
        return "UPDATED";
    }

    public Task<UserAccessProfileDto> GetUserAccessProfileAsync(string username, CancellationToken ct = default)
        => Task.FromResult(new UserAccessProfileDto
        {
            Username = string.IsNullOrWhiteSpace(username) ? "TEST_USER" : username,
            RoleCode = "ADMIN",
            RoleName = "Yönetici (Admin)",
            OrgUnitId = 1,
            OrgUnitScopeType = "GENEL",
            OrgUnitName = "Genel Merkez",
            CanViewAllInScope = true,
            CanDeleteAnyInScope = false,
            CanChangeRecordStatus = true,
            CanAccessFiber = true,
            AllowedOrgUnitIds = [1, 10, 20, 101, 201, 1011, 2011],
            AllowedViewTaskIds = _tasks.Select(t => t.Id).ToList()
        });

    public Task<List<TaskDefinitionDto>> GetTasksForUserAsync(string username, CancellationToken ct = default)
        => Task.FromResult(_tasks.OrderBy(t => t.SortOrder).ToList());

    public Task<List<NearbyFieldRecordDto>> GetNearbyRecordsAsync(
        string requestingUsername,
        double? latitude,
        double? longitude,
        double radiusMeters,
        int limit = 200,
        CancellationToken ct = default)
    {
        var hasCenter = latitude.HasValue && longitude.HasValue && radiusMeters > 0;
        var list = _records.Values
            .Where(v => !v.IsDeleted
                        && v.Request.Latitude.HasValue
                        && v.Request.Longitude.HasValue
                        && IsIncludedInMobileSync(v.Request.RecordStatus))
            .Select(v =>
            {
                double? dist = null;
                if (hasCenter)
                {
                    dist = Math.Round(HaversineMeters(
                        latitude!.Value, longitude!.Value,
                        v.Request.Latitude!.Value, v.Request.Longitude!.Value), 1);
                }
                var label = !string.IsNullOrWhiteSpace(v.Request.DropdownPathJson)
                    ? ParseLabel(v.Request.DropdownPathJson)
                    : (!string.IsNullOrWhiteSpace(v.Request.TaskName) ? v.Request.TaskName : "Kayıt");
                return new NearbyFieldRecordDto
                {
                    RecordGuid = v.Request.RecordGuid,
                    Username = v.Response.Username,
                    TaskId = v.Request.TaskId,
                    TaskTypeCode = v.Request.TaskTypeCode,
                    TaskName = v.Request.TaskName,
                    OrgUnitId = v.Request.OrgUnitId,
                    Level1ItemId = v.Request.Level1ItemId,
                    Level2ItemId = v.Request.Level2ItemId,
                    Level3ItemId = v.Request.Level3ItemId,
                    SelectedItemId = v.Request.SelectedItemId,
                    DropdownPathLabel = label,
                    DropdownPathJson = v.Request.DropdownPathJson,
                    DynamicValuesJson = v.Request.DynamicValuesJson,
                    Notes = v.Request.Notes ?? string.Empty,
                    Amount = v.Request.Amount <= 0 ? 1 : v.Request.Amount,
                    EstimatedCost = v.Request.EstimatedCost,
                    CurrencyCode = v.Request.CurrencyCode,
                    GeometryType = string.IsNullOrWhiteSpace(v.Request.GeometryType) ? "POINT" : v.Request.GeometryType,
                    GeometryWkt = !string.IsNullOrWhiteSpace(v.Request.GeometryWkt)
                        ? v.Request.GeometryWkt
                        : (v.Request.Longitude.HasValue && v.Request.Latitude.HasValue
                            ? string.Format(CultureInfo.InvariantCulture, "POINT ({0:0.#######} {1:0.#######})", v.Request.Longitude.Value, v.Request.Latitude.Value)
                            : null),
                    Latitude = v.Request.Latitude,
                    Longitude = v.Request.Longitude,
                    AccuracyMeters = v.Request.AccuracyMeters,
                    LocationSource = v.Request.LocationSource,
                    RecoveryLatitude = v.Request.RecoveryLatitude,
                    RecoveryLongitude = v.Request.RecoveryLongitude,
                    RecoveryAccuracyMeters = v.Request.RecoveryAccuracyMeters,
                    CapturedAt = v.Request.CapturedAt,
                    SyncedAtUtc = v.Response.SyncedAtUtc,
                    Status = v.Response.Status,
                    PhotoCount = v.Request.Photos.Count,
                    DistanceMeters = dist
                };
            });

        if (hasCenter)
        {
            list = list.Where(r => r.DistanceMeters.HasValue && r.DistanceMeters.Value <= radiusMeters)
                       .OrderBy(r => r.DistanceMeters!.Value);
        }
        else
        {
            list = list.OrderByDescending(r => r.CapturedAt);
        }

        return Task.FromResult(list.Take(Math.Clamp(limit, 1, 500)).ToList());
    }

    private static string ParseLabel(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return "Kayıt";
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind == JsonValueKind.Array)
            {
                var names = doc.RootElement.EnumerateArray()
                    .Select(e => e.TryGetProperty("name", out var n) ? n.GetString() : null)
                    .Where(s => !string.IsNullOrWhiteSpace(s))
                    .ToList();
                if (names.Count > 0) return string.Join(" > ", names);
            }
        }
        catch { }
        return "Kayıt";
    }

    private static double HaversineMeters(double lat1, double lon1, double lat2, double lon2)
    {
        const double R = 6371000.0;
        var dLat = (lat2 - lat1) * Math.PI / 180.0;
        var dLon = (lon2 - lon1) * Math.PI / 180.0;
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        return R * 2.0 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1.0 - a));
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

    public Task RevokeUserAuthSessionsAsync(string username, CancellationToken ct = default)
        => Task.CompletedTask;

    public Task<bool> IsAuthSessionRevokedAsync(string sessionGuid, CancellationToken ct = default)
        => Task.FromResult(false);

    public Task MarkPhotoUploadedAsync(string photoGuid, string sha256, string remoteUrl, CancellationToken ct = default)
        => Task.CompletedTask;

    public async Task<(UserAccessProfileDto UserAccess, List<TaskTypeDto> TaskTypes, List<TaskDefinitionDto> Tasks, bool? ShowDebugTabsOverride)> GetUserBootstrapAsync(
        string username, CancellationToken ct = default)
    {
        var profile = await GetUserAccessProfileAsync(username, ct);
        var types = await GetTaskTypesAsync(ct);
        var tasks = await GetTasksForUserAsync(username, ct);
        var debugOverride = await GetUserShowDebugTabsAsync(username, ct);
        return (profile, types, tasks, debugOverride);
    }

    public Task<(string Status, string? PhoneNumber, DateTimeOffset? ExpiresAt)> VerifySmsOtpAtomicAsync(
        string otpId, string username, string otpHash, string? deviceId, string sessionGuid, int validityHours, int maxAttempts, CancellationToken ct = default)
    {
        if (!_otps.TryGetValue(otpId, out var e) || !e.Username.Equals(username, StringComparison.OrdinalIgnoreCase))
            return Task.FromResult<(string, string?, DateTimeOffset?)>(("NOT_FOUND", null, null));
        if (e.VerifiedAt is not null)
            return Task.FromResult<(string, string?, DateTimeOffset?)>(("ALREADY_USED", e.Phone, null));
        if (e.ExpiresAt < DateTimeOffset.UtcNow)
            return Task.FromResult<(string, string?, DateTimeOffset?)>(("EXPIRED", e.Phone, null));
        if (e.Attempts >= Math.Max(1, maxAttempts))
            return Task.FromResult<(string, string?, DateTimeOffset?)>(("TOO_MANY_ATTEMPTS", e.Phone, null));
        if (!string.Equals(e.Hash, otpHash, StringComparison.Ordinal))
        {
            _otps[otpId] = e with { Attempts = e.Attempts + 1 };
            return Task.FromResult<(string, string?, DateTimeOffset?)>(("INVALID_CODE", e.Phone, null));
        }
        _otps[otpId] = e with { VerifiedAt = DateTimeOffset.UtcNow };
        var exp = DateTimeOffset.UtcNow.AddHours(Math.Max(1, validityHours));
        return Task.FromResult<(string, string?, DateTimeOffset?)>(("OK", e.Phone, exp));
    }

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

    // --- Admin Configuration Studio (In-Memory) ---
    private readonly List<OrgUnitDto> _orgUnits =
    [
        new() { Id = 1, ParentId = null, ScopeType = "GENEL", Code = "GENEL_MERKEZ", Name = "Genel Merkez" },
        new() { Id = 10, ParentId = 1, ScopeType = "BOLGE", Code = "BOLGE_IC_ANADOLU", Name = "İç Anadolu Bölgesi" },
        new() { Id = 20, ParentId = 1, ScopeType = "BOLGE", Code = "BOLGE_MARMARA", Name = "Marmara Bölgesi" },
        new() { Id = 101, ParentId = 10, ScopeType = "IL", Code = "IL_ANKARA", Name = "Ankara İli" },
        new() { Id = 201, ParentId = 20, ScopeType = "IL", Code = "IL_ISTANBUL", Name = "İstanbul İli" },
        new() { Id = 1011, ParentId = 101, ScopeType = "MUDURLUK", Code = "MUD_ANKARA_CANKAYA", Name = "Çankaya İşletme Müd." },
    ];

    private readonly List<RoleDto> _roles =
    [
        new() { Id = 1, Code = "ADMIN", Name = "Yönetici (Admin)", CanViewAllInScope = true, CanDeleteAnyInScope = true, ShowDebugTabs = true },
        new() { Id = 2, Code = "GENERAL_USER", Name = "Bölge / Genel Kullanıcı", CanViewAllInScope = true, CanDeleteAnyInScope = false, ShowDebugTabs = false },
        new() { Id = 3, Code = "NORMAL_USER", Name = "Saha Kullanıcısı", CanViewAllInScope = true, CanDeleteAnyInScope = false, ShowDebugTabs = false },
        new() { Id = 4, Code = "FIELD_PRIVATE", Name = "Saha (Sadece Kendi)", CanViewAllInScope = false, CanDeleteAnyInScope = false, ShowDebugTabs = false },
    ];

    private readonly List<UserRoleScopeDto> _userScopes =
    [
        new() { Id = 1, Username = "TEST_USER", RoleId = 1, OrgUnitId = 1 },
        new() { Id = 2, Username = "il.ankara", RoleId = 3, OrgUnitId = 101 },
        new() { Id = 3, Username = "saha.gizli", RoleId = 4, OrgUnitId = 101 },
    ];

    private readonly List<UserConfigDto> _userConfigs = [];
    private readonly List<TaskRoleAccessDto> _taskRoleAccess =
    [
        new() { TaskId = 1001, RoleId = 1, CanCreate = true, CanView = true },
        new() { TaskId = 1002, RoleId = 1, CanCreate = true, CanView = true },
        new() { TaskId = 1003, RoleId = 1, CanCreate = true, CanView = true },
        new() { TaskId = 1001, RoleId = 3, CanCreate = true, CanView = true },
        new() { TaskId = 1003, RoleId = 3, CanCreate = true, CanView = true },
    ];

    public Task<AdminSnapshotDto> GetAdminSnapshotAsync(CancellationToken ct = default)
        => Task.FromResult(new AdminSnapshotDto
        {
            Configs = _configs.ToList(),
            OrgUnits = _orgUnits.ToList(),
            Roles = _roles.ToList(),
            UserRoleScopes = _userScopes.ToList(),
            UserConfigs = _userConfigs.ToList(),
            TaskTypes = _taskTypes.OrderBy(t => t.SortOrder).ToList(),
            Tasks = _tasks.OrderBy(t => t.SortOrder).ToList(),
            TaskRoleAccess = _taskRoleAccess.ToList(),
            DropdownItems = _dropdowns.OrderBy(d => d.LevelNo).ThenBy(d => d.SortOrder).ToList(),
            FiberColorStandards = _fiberStandards.OrderBy(s => s.SortOrder).ToList(),
            RecordStatuses = _recordStatuses.OrderBy(s => s.SortOrder).ToList()
        });

    public Task SaveAdminConfigsAsync(List<AppConfigEntryDto> configs, CancellationToken ct = default)
    {
        foreach (var c in configs)
        {
            var idx = _configs.FindIndex(x => x.ConfigKey.Equals(c.ConfigKey, StringComparison.OrdinalIgnoreCase));
            if (idx >= 0) _configs[idx] = c; else _configs.Add(c);
        }
        return Task.CompletedTask;
    }

    public Task UpsertOrgUnitAsync(OrgUnitDto unit, CancellationToken ct = default)
    {
        var idx = _orgUnits.FindIndex(x => x.Id == unit.Id);
        if (idx >= 0) _orgUnits[idx] = unit; else _orgUnits.Add(unit);
        return Task.CompletedTask;
    }

    public Task UpsertRoleAsync(RoleDto role, CancellationToken ct = default)
    {
        var idx = _roles.FindIndex(x => x.Id == role.Id);
        if (idx >= 0) _roles[idx] = role; else _roles.Add(role);
        return Task.CompletedTask;
    }

    public Task UpsertUserRoleScopeAsync(UserRoleScopeDto scope, CancellationToken ct = default)
    {
        if (scope.Id <= 0) scope.Id = _userScopes.Count > 0 ? _userScopes.Max(x => x.Id) + 1 : 1;
        var idx = _userScopes.FindIndex(x => x.Id == scope.Id);
        if (idx >= 0) _userScopes[idx] = scope; else _userScopes.Add(scope);
        return Task.CompletedTask;
    }

    public Task DeleteUserRoleScopeAsync(long id, CancellationToken ct = default)
    {
        _userScopes.RemoveAll(x => x.Id == id);
        return Task.CompletedTask;
    }

    public Task<List<UserConfigDto>> SearchCorporateUsersAsync(string query, CancellationToken ct = default)
    {
        var q = (query ?? string.Empty).Trim();
        return Task.FromResult(new List<UserConfigDto>
        {
            new() { UserId = 1, Username = "184575", DisplayName = "Admin 184575", IsActive = true },
            new() { UserId = 2, Username = "184844", DisplayName = "Admin 184844", IsActive = true },
            new() { UserId = 3, Username = "062850", DisplayName = "Admin 062850", IsActive = true },
        }.Where(u => string.IsNullOrEmpty(q) || u.Username.Contains(q, StringComparison.OrdinalIgnoreCase)).ToList());
    }

    public Task UpsertUserConfigAsync(UserConfigDto userCfg, CancellationToken ct = default)
    {
        var idx = _userConfigs.FindIndex(x => x.Username.Equals(userCfg.Username, StringComparison.OrdinalIgnoreCase));
        if (idx >= 0) _userConfigs[idx] = userCfg; else _userConfigs.Add(userCfg);
        return Task.CompletedTask;
    }

    public Task<(bool Allowed, string? Reason)> IsUserAllowedToLoginAsync(
        string username,
        bool requireRegisteredUser,
        CancellationToken ct = default)
    {
        var cfg = _userConfigs.FirstOrDefault(x => x.Username.Equals(username, StringComparison.OrdinalIgnoreCase));
        if (cfg is not null && !cfg.IsActive)
            return Task.FromResult<(bool, string?)>((false, "ROTA hesabınız pasif durumdadır. Yönetici ile iletişime geçin."));

        if (requireRegisteredUser && !_userScopes.Any(s => s.Username.Equals(username, StringComparison.OrdinalIgnoreCase) && s.IsActive))
            return Task.FromResult<(bool, string?)>((false, "Bu sicil için ROTA uygulama erişim yetkisi tanımlı değil. Yönetici ile iletişime geçin."));

        return Task.FromResult<(bool, string?)>((true, null));
    }

    public Task UpsertTaskTypeAsync(TaskTypeDto taskType, CancellationToken ct = default)
    {
        var idx = _taskTypes.FindIndex(x => x.Id == taskType.Id);
        if (idx >= 0) _taskTypes[idx] = taskType; else _taskTypes.Add(taskType);
        return Task.CompletedTask;
    }

    public Task UpsertTaskWithFieldsAsync(TaskDefinitionDto task, CancellationToken ct = default)
    {
        var idx = _tasks.FindIndex(x => x.Id == task.Id);
        if (idx >= 0) _tasks[idx] = task; else _tasks.Add(task);
        return Task.CompletedTask;
    }

    public Task ReplaceTaskRoleAccessForRoleAsync(long roleId, List<TaskRoleAccessDto> entries, CancellationToken ct = default)
    {
        _taskRoleAccess.RemoveAll(x => x.RoleId == roleId);
        _taskRoleAccess.AddRange(entries);
        return Task.CompletedTask;
    }

    public Task UpsertDropdownItemAsync(DropdownItemDto item, CancellationToken ct = default)
    {
        var idx = _dropdowns.FindIndex(x => x.Id == item.Id);
        if (idx >= 0) _dropdowns[idx] = item; else _dropdowns.Add(item);
        return Task.CompletedTask;
    }

    public Task<List<RecordPhotoMetaDto>> GetRecordPhotosAsync(string recordGuid, CancellationToken ct = default)
    {
        if (!_records.TryGetValue(recordGuid, out var entry) || entry.IsDeleted)
            return Task.FromResult(new List<RecordPhotoMetaDto>());

        var list = entry.Request.Photos
            .OrderBy(p => p.SequenceNo)
            .Select(p => new RecordPhotoMetaDto
            {
                PhotoGuid = p.PhotoGuid,
                RecordGuid = recordGuid,
                SequenceNo = p.SequenceNo,
                FileName = p.FileName,
                FileSizeBytes = p.FileSizeBytes ?? 0,
                MimeType = p.MimeType,
                UploadStatus = p.UploadStatus,
                RemoteFileUrl = p.RemoteFileUrl,
                CapturedAt = p.CapturedAt
            })
            .ToList();
        return Task.FromResult(list);
    }

    public Task<RecordPhotoMetaDto?> GetPhotoByGuidAsync(string photoGuid, CancellationToken ct = default)
    {
        foreach (var kvp in _records)
        {
            if (kvp.Value.IsDeleted) continue;
            var p = kvp.Value.Request.Photos.FirstOrDefault(x =>
                x.PhotoGuid.Equals(photoGuid, StringComparison.OrdinalIgnoreCase));
            if (p is not null)
            {
                return Task.FromResult<RecordPhotoMetaDto?>(new RecordPhotoMetaDto
                {
                    PhotoGuid = p.PhotoGuid,
                    RecordGuid = kvp.Key,
                    SequenceNo = p.SequenceNo,
                    FileName = p.FileName,
                    FileSizeBytes = p.FileSizeBytes ?? 0,
                    MimeType = p.MimeType,
                    UploadStatus = p.UploadStatus,
                    RemoteFileUrl = p.RemoteFileUrl,
                    CapturedAt = p.CapturedAt
                });
            }
        }
        return Task.FromResult<RecordPhotoMetaDto?>(null);
    }

    private readonly List<FiberColorStandardDto> _fiberStandards =
    [
        new()
        {
            Id = 1, Code = "TIA_598_D", Name = "TIA-598-D (EIA/TIA)", IsDefault = true, IsActive = true, SortOrder = 10,
            Colors =
            [
                new() { Id = 1, StandardId = 1, SeqNo = 1,  ColorNameTr = "Mavi",       ColorNameEn = "Blue",   ShortCode = "BL", HexColor = "#2563EB", TextColor = "#FFFFFF" },
                new() { Id = 2, StandardId = 1, SeqNo = 2,  ColorNameTr = "Turuncu",    ColorNameEn = "Orange", ShortCode = "OR", HexColor = "#F97316", TextColor = "#111827" },
                new() { Id = 3, StandardId = 1, SeqNo = 3,  ColorNameTr = "Yeşil",      ColorNameEn = "Green",  ShortCode = "GR", HexColor = "#16A34A", TextColor = "#FFFFFF" },
                new() { Id = 4, StandardId = 1, SeqNo = 4,  ColorNameTr = "Kahverengi", ColorNameEn = "Brown",  ShortCode = "BR", HexColor = "#78350F", TextColor = "#FFFFFF" },
                new() { Id = 5, StandardId = 1, SeqNo = 5,  ColorNameTr = "Gri",        ColorNameEn = "Slate",  ShortCode = "SL", HexColor = "#64748B", TextColor = "#FFFFFF" },
                new() { Id = 6, StandardId = 1, SeqNo = 6,  ColorNameTr = "Beyaz",      ColorNameEn = "White",  ShortCode = "WH", HexColor = "#F8FAFC", TextColor = "#111827", BorderColor = "#9CA3AF" },
                new() { Id = 7, StandardId = 1, SeqNo = 7,  ColorNameTr = "Kırmızı",    ColorNameEn = "Red",    ShortCode = "RD", HexColor = "#DC2626", TextColor = "#FFFFFF" },
                new() { Id = 8, StandardId = 1, SeqNo = 8,  ColorNameTr = "Siyah",      ColorNameEn = "Black",  ShortCode = "BK", HexColor = "#111827", TextColor = "#FFFFFF", BorderColor = "#475569" },
                new() { Id = 9, StandardId = 1, SeqNo = 9,  ColorNameTr = "Sarı",       ColorNameEn = "Yellow", ShortCode = "YL", HexColor = "#FACC15", TextColor = "#111827", BorderColor = "#CA8A04" },
                new() { Id = 10, StandardId = 1, SeqNo = 10, ColorNameTr = "Mor",       ColorNameEn = "Violet", ShortCode = "VI", HexColor = "#7C3AED", TextColor = "#FFFFFF" },
                new() { Id = 11, StandardId = 1, SeqNo = 11, ColorNameTr = "Pembe",     ColorNameEn = "Rose",   ShortCode = "RS", HexColor = "#F472B6", TextColor = "#111827" },
                new() { Id = 12, StandardId = 1, SeqNo = 12, ColorNameTr = "Turkuaz",   ColorNameEn = "Aqua",   ShortCode = "AQ", HexColor = "#22D3EE", TextColor = "#111827", BorderColor = "#0891B2" },
            ]
        }
    ];

    private readonly ConcurrentDictionary<string, FiberEnclosureBundleDto> _fiberEnclosures = new(StringComparer.OrdinalIgnoreCase);

    public Task<List<FiberColorStandardDto>> GetFiberColorStandardsAsync(CancellationToken ct = default)
        => Task.FromResult(_fiberStandards.OrderBy(s => s.SortOrder).ToList());

    public Task<List<OfdcHeightOptionDto>> GetOfdcHeightOptionsAsync(CancellationToken ct = default)
        => Task.FromResult(new List<OfdcHeightOptionDto>
        {
            new() { Id = 1, HeightU = 12, Label = "12U", SortOrder = 10, IsActive = true },
            new() { Id = 2, HeightU = 20, Label = "20U", SortOrder = 20, IsActive = true },
            new() { Id = 3, HeightU = 24, Label = "24U", SortOrder = 30, IsActive = true },
            new() { Id = 4, HeightU = 42, Label = "42U", SortOrder = 40, IsActive = true },
        });

    public Task<List<OfdcShelfTypeDto>> GetOfdcShelfTypesAsync(CancellationToken ct = default)
        => Task.FromResult(new List<OfdcShelfTypeDto>
        {
            new() { Code = "OFEB",  Name = "OFEB (Ek Bloğu)",         Description = "Sadece ek kaseti içerir.", HasCassettes = true,  HasPorts = false, SortOrder = 10, IsActive = true },
            new() { Code = "OFBB",  Name = "OFBB (Bağlantı / Patch)", Description = "Sadece patch port içerir.", HasCassettes = false, HasPorts = true,  SortOrder = 20, IsActive = true },
            new() { Code = "OFSB",  Name = "OFSB (Sonlandırma)",      Description = "Ek kaseti + patch port.",  HasCassettes = true,  HasPorts = true,  SortOrder = 30, IsActive = true },
            new() { Code = "OTHER", Name = "Diğer (Other)",           Description = "Özel raf tipi.",           HasCassettes = true,  HasPorts = true,  SortOrder = 40, IsActive = true },
        });

    public Task<List<OfdcCapacityOptionDto>> GetOfdcCapacityOptionsAsync(CancellationToken ct = default)
    {
        int[] vals = [12, 24, 48, 72, 96, 144];
        var list = new List<OfdcCapacityOptionDto>();
        long id = 1;
        foreach (var v in vals)
            list.Add(new() { Id = id++, OptionGroup = "PORT_COUNT", CapacityVal = v, Label = $"{v} Port", SortOrder = v, IsActive = true });
        foreach (var v in vals)
            list.Add(new() { Id = id++, OptionGroup = "CASSETTE_CAP", CapacityVal = v, Label = $"{v} Fiber", SortOrder = v, IsActive = true });
        return Task.FromResult(list);
    }

    public Task UpsertFiberColorStandardAsync(FiberColorStandardDto standard, CancellationToken ct = default)
    {
        var idx = _fiberStandards.FindIndex(s => s.Id == standard.Id);
        if (idx >= 0) _fiberStandards[idx] = standard; else _fiberStandards.Add(standard);
        return Task.CompletedTask;
    }

    public Task<List<FiberEnclosureSummaryDto>> GetFiberEnclosuresAsync(
        string requestingUsername,
        double? latitude = null,
        double? longitude = null,
        double? radiusMeters = null,
        CancellationToken ct = default)
    {
        var list = _fiberEnclosures.Values
            .Where(e => IsIncludedInMobileSync(e.RecordStatus))
            .Select(e =>
            {
                var code = string.IsNullOrWhiteSpace(e.RecordStatus) ? "ACIK" : e.RecordStatus.Trim().ToUpperInvariant();
                var st = _recordStatuses.FirstOrDefault(s => string.Equals(s.Code, code, StringComparison.OrdinalIgnoreCase));
                return new FiberEnclosureSummaryDto
                {
                    EnclosureGuid = e.EnclosureGuid,
                    Code = e.Code,
                    Name = e.Name,
                    EnclosureType = e.EnclosureType,
                    Latitude = e.Latitude,
                    Longitude = e.Longitude,
                    OrgUnitId = e.OrgUnitId,
                    Username = e.Username,
                    RecordStatus = code,
                    RecordStatusName = st?.Name ?? code,
                    RecordStatusColor = st?.ColorHex ?? "#2563EB",
                    CassetteCount = e.Cassettes.Count,
                    CableCount = e.Cables.Count,
                    SpliceCount = e.Connections.Count(c => c.ConnType == "SPLICE"),
                    ParkedCount = e.Connections.Count(c => c.ConnType == "PARKED"),
                    PhotoCount = e.Photos.Count,
                    UpdatedAt = e.UpdatedAt
                };
            }).OrderByDescending(x => x.UpdatedAt).ToList();
        return Task.FromResult(list);
    }

    public Task<FiberEnclosureBundleDto?> GetFiberEnclosureBundleAsync(string enclosureGuid, CancellationToken ct = default)
        => Task.FromResult(_fiberEnclosures.TryGetValue(enclosureGuid, out var b) ? b : null);

    public Task<FiberEnclosureBundleDto> UpsertFiberEnclosureBundleAsync(FiberEnclosureBundleDto bundle, string username, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(bundle.Username)) bundle.Username = username;
        bundle.UpdatedAt = DateTimeOffset.UtcNow;
        _fiberEnclosures[bundle.EnclosureGuid] = bundle;
        return Task.FromResult(bundle);
    }

    public Task<(bool Deleted, bool Forbidden)> DeleteFiberEnclosureAsync(string enclosureGuid, string requestingUsername, CancellationToken ct = default)
        => Task.FromResult((_fiberEnclosures.TryRemove(enclosureGuid, out _), false));

    public Task<string> UpdateFiberStatusAsync(string enclosureGuid, string requestingUsername, string recordStatus, CancellationToken ct = default)
    {
        if (!_fiberEnclosures.TryGetValue(enclosureGuid, out var b)) return Task.FromResult("NOT_FOUND");
        b.RecordStatus = string.IsNullOrWhiteSpace(recordStatus) ? "ACIK" : recordStatus.Trim().ToUpperInvariant();
        b.UpdatedAt = DateTimeOffset.UtcNow;
        return Task.FromResult("UPDATED");
    }
}
