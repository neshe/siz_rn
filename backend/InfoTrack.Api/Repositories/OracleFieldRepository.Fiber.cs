using System.Data;
using Dapper;
using InfoTrack.Api.Models;
using Oracle.ManagedDataAccess.Client;

namespace InfoTrack.Api.Repositories;

public sealed partial class OracleFieldRepository
{
    private static async Task<bool> ResolveUserCanAccessFiberAsync(
        OracleConnection conn,
        string username,
        string primaryRoleCode,
        CancellationToken ct)
    {
        try
        {
            const string sql = """
                SELECT NVL(MAX(NVL(r.CAN_ACCESS_FIBER, 0)), 0)
                FROM USER_ROLE_SCOPE u
                JOIN ROLE r ON r.ID = u.ROLE_ID
                WHERE UPPER(u.USERNAME) = UPPER(:Username)
                  AND u.IS_ACTIVE = 1
                  AND r.IS_ACTIVE = 1
                """;
            var flag = await conn.ExecuteScalarAsync<int>(
                new CommandDefinition(sql, new { Username = username }, cancellationToken: ct));
            if (flag == 1) return true;
            return string.Equals(primaryRoleCode, "ADMIN", StringComparison.OrdinalIgnoreCase);
        }
        catch (OracleException ex) when (ex.Number is 942 or 904)
        {
            return string.Equals(primaryRoleCode, "ADMIN", StringComparison.OrdinalIgnoreCase);
        }
    }

    public async Task<List<FiberColorStandardDto>> GetFiberColorStandardsAsync(CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            var standards = (await conn.QueryAsync<FiberColorStandardDto>(new CommandDefinition("""
                SELECT ID          AS Id,
                       CODE        AS Code,
                       NAME        AS Name,
                       DESCRIPTION AS Description,
                       IS_DEFAULT  AS IsDefault,
                       IS_ACTIVE   AS IsActive,
                       SORT_ORDER  AS SortOrder
                FROM FIBER_COLOR_STANDARD
                WHERE IS_ACTIVE = 1
                ORDER BY SORT_ORDER ASC, ID ASC
                """, cancellationToken: ct))).ToList();

            var colors = (await conn.QueryAsync<FiberColorCodeDto>(new CommandDefinition("""
                SELECT ID            AS Id,
                       STANDARD_ID   AS StandardId,
                       SEQ_NO        AS SeqNo,
                       COLOR_NAME_TR AS ColorNameTr,
                       COLOR_NAME_EN AS ColorNameEn,
                       SHORT_CODE    AS ShortCode,
                       HEX_COLOR     AS HexColor,
                       TEXT_COLOR    AS TextColor,
                       BORDER_COLOR  AS BorderColor,
                       HAS_STRIPE    AS HasStripe,
                       STRIPE_COLOR  AS StripeColor
                FROM FIBER_COLOR_CODE
                ORDER BY STANDARD_ID ASC, SEQ_NO ASC
                """, cancellationToken: ct))).ToList();

            var lookup = colors.GroupBy(c => c.StandardId).ToDictionary(g => g.Key, g => g.ToList());
            foreach (var s in standards)
            {
                if (lookup.TryGetValue(s.Id, out var list))
                    s.Colors = list;
            }
            return standards;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904)
        {
            return [];
        }
    }

    public async Task<List<OfdcHeightOptionDto>> GetOfdcHeightOptionsAsync(CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            var rows = (await conn.QueryAsync<OfdcHeightOptionDto>(new CommandDefinition("""
                SELECT ID         AS Id,
                       HEIGHT_U   AS HeightU,
                       LABEL      AS Label,
                       SORT_ORDER AS SortOrder,
                       IS_ACTIVE  AS IsActive
                FROM OFDC_HEIGHT_OPTIONS
                WHERE IS_ACTIVE = 1
                ORDER BY SORT_ORDER ASC, HEIGHT_U ASC
                """, cancellationToken: ct))).ToList();
            if (rows.Count > 0) return rows;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904)
        {
            // Fallback before migration 26 is executed
        }

        return
        [
            new() { Id = 1, HeightU = 12, Label = "12U", SortOrder = 10, IsActive = true },
            new() { Id = 2, HeightU = 20, Label = "20U", SortOrder = 20, IsActive = true },
            new() { Id = 3, HeightU = 24, Label = "24U", SortOrder = 30, IsActive = true },
            new() { Id = 4, HeightU = 42, Label = "42U", SortOrder = 40, IsActive = true },
        ];
    }

    public async Task<List<OfdcShelfTypeDto>> GetOfdcShelfTypesAsync(CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            var rows = (await conn.QueryAsync<OfdcShelfTypeDto>(new CommandDefinition("""
                SELECT CODE          AS Code,
                       NAME          AS Name,
                       DESCRIPTION   AS Description,
                       HAS_CASSETTES AS HasCassettes,
                       HAS_PORTS     AS HasPorts,
                       SORT_ORDER    AS SortOrder,
                       IS_ACTIVE     AS IsActive
                FROM OFDC_SHELF_TYPES
                WHERE IS_ACTIVE = 1
                ORDER BY SORT_ORDER ASC, CODE ASC
                """, cancellationToken: ct))).ToList();
            if (rows.Count > 0) return rows;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904) { }

        return
        [
            new() { Code = "OFEB",  Name = "OFEB (Ek Bloğu)",         Description = "Sadece ek kaseti içerir.", HasCassettes = true,  HasPorts = false, SortOrder = 10, IsActive = true },
            new() { Code = "OFBB",  Name = "OFBB (Bağlantı / Patch)", Description = "Sadece patch port içerir.", HasCassettes = false, HasPorts = true,  SortOrder = 20, IsActive = true },
            new() { Code = "OFSB",  Name = "OFSB (Sonlandırma)",      Description = "Ek kaseti + patch port.",  HasCassettes = true,  HasPorts = true,  SortOrder = 30, IsActive = true },
            new() { Code = "OTHER", Name = "Diğer (Other)",           Description = "Özel raf tipi.",           HasCassettes = true,  HasPorts = true,  SortOrder = 40, IsActive = true },
        ];
    }

    public async Task<List<OfdcCapacityOptionDto>> GetOfdcCapacityOptionsAsync(CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            var rows = (await conn.QueryAsync<OfdcCapacityOptionDto>(new CommandDefinition("""
                SELECT ID           AS Id,
                       OPTION_GROUP AS OptionGroup,
                       CAPACITY_VAL AS CapacityVal,
                       LABEL        AS Label,
                       SORT_ORDER   AS SortOrder,
                       IS_ACTIVE    AS IsActive
                FROM OFDC_CAPACITY_OPTIONS
                WHERE IS_ACTIVE = 1
                ORDER BY OPTION_GROUP ASC, SORT_ORDER ASC, CAPACITY_VAL ASC
                """, cancellationToken: ct))).ToList();
            if (rows.Count > 0) return rows;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904) { }

        int[] vals = [12, 24, 48, 72, 96, 144];
        var list = new List<OfdcCapacityOptionDto>();
        long id = 1;
        foreach (var v in vals)
            list.Add(new() { Id = id++, OptionGroup = "PORT_COUNT", CapacityVal = v, Label = $"{v} Port", SortOrder = v, IsActive = true });
        foreach (var v in vals)
            list.Add(new() { Id = id++, OptionGroup = "CASSETTE_CAP", CapacityVal = v, Label = $"{v} Fiber", SortOrder = v, IsActive = true });
        return list;
    }

    public async Task UpsertFiberColorStandardAsync(FiberColorStandardDto standard, CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        if (standard.IsDefault)
        {
            await conn.ExecuteAsync(new CommandDefinition(
                "UPDATE FIBER_COLOR_STANDARD SET IS_DEFAULT = 0 WHERE ID <> :Id",
                new { standard.Id }, transaction: tx, cancellationToken: ct));
        }

        const string mergeStd = """
            MERGE INTO FIBER_COLOR_STANDARD t
            USING (SELECT :Id AS ID FROM DUAL) s
            ON (t.ID = s.ID)
            WHEN MATCHED THEN
                UPDATE SET CODE = :Code, NAME = :Name, DESCRIPTION = :Description,
                           IS_DEFAULT = :IsDefault, IS_ACTIVE = :IsActive, SORT_ORDER = :SortOrder
            WHEN NOT MATCHED THEN
                INSERT (ID, CODE, NAME, DESCRIPTION, IS_DEFAULT, IS_ACTIVE, SORT_ORDER)
                VALUES (:Id, :Code, :Name, :Description, :IsDefault, :IsActive, :SortOrder)
            """;
        await conn.ExecuteAsync(new CommandDefinition(mergeStd, new
        {
            standard.Id,
            standard.Code,
            standard.Name,
            standard.Description,
            IsDefault = standard.IsDefault ? 1 : 0,
            IsActive = standard.IsActive ? 1 : 0,
            standard.SortOrder
        }, transaction: tx, cancellationToken: ct));

        await conn.ExecuteAsync(new CommandDefinition(
            "DELETE FROM FIBER_COLOR_CODE WHERE STANDARD_ID = :StandardId",
            new { StandardId = standard.Id }, transaction: tx, cancellationToken: ct));

        const string insColor = """
            INSERT INTO FIBER_COLOR_CODE (
                STANDARD_ID, SEQ_NO, COLOR_NAME_TR, COLOR_NAME_EN, SHORT_CODE,
                HEX_COLOR, TEXT_COLOR, BORDER_COLOR, HAS_STRIPE, STRIPE_COLOR
            ) VALUES (
                :StandardId, :SeqNo, :ColorNameTr, :ColorNameEn, :ShortCode,
                :HexColor, :TextColor, :BorderColor, :HasStripe, :StripeColor
            )
            """;
        foreach (var c in standard.Colors.OrderBy(x => x.SeqNo))
        {
            await conn.ExecuteAsync(new CommandDefinition(insColor, new
            {
                StandardId = standard.Id,
                c.SeqNo,
                c.ColorNameTr,
                c.ColorNameEn,
                c.ShortCode,
                c.HexColor,
                TextColor = string.IsNullOrWhiteSpace(c.TextColor) ? "#FFFFFF" : c.TextColor,
                c.BorderColor,
                HasStripe = c.HasStripe ? 1 : 0,
                c.StripeColor
            }, transaction: tx, cancellationToken: ct));
        }

        await tx.CommitAsync(ct);
    }

    public async Task<List<FiberEnclosureSummaryDto>> GetFiberEnclosuresAsync(
        string requestingUsername,
        double? latitude = null,
        double? longitude = null,
        double? radiusMeters = null,
        CancellationToken ct = default)
    {
        try
        {
            var access = await GetUserAccessProfileAsync(requestingUsername, ct);
            await using var conn = CreateConnection();
            var all = (await conn.QueryAsync<FiberEnclosureSummaryDto>(new CommandDefinition("""
                SELECT e.ENCLOSURE_GUID AS EnclosureGuid,
                       e.CODE           AS Code,
                       e.NAME           AS Name,
                       e.ENCLOSURE_TYPE AS EnclosureType,
                       e.RACK_HEIGHT_U  AS RackHeightU,
                       e.FLOOR_NAME     AS FloorName,
                       e.ROOM_NAME      AS RoomName,
                       e.LATITUDE       AS Latitude,
                       e.LONGITUDE      AS Longitude,
                       e.ORG_UNIT_ID    AS OrgUnitId,
                       e.USERNAME       AS Username,
                       NVL(e.RECORD_STATUS, 'ACIK') AS RecordStatus,
                       NVL(rs.NAME, NVL(e.RECORD_STATUS, 'ACIK')) AS RecordStatusName,
                       NVL(rs.COLOR_HEX, '#2563EB') AS RecordStatusColor,
                       (SELECT COUNT(*) FROM FIBER_CASSETTE   c WHERE c.ENCLOSURE_GUID = e.ENCLOSURE_GUID) AS CassetteCount,
                       (SELECT COUNT(*) FROM FIBER_CABLE      k WHERE k.ENCLOSURE_GUID = e.ENCLOSURE_GUID) AS CableCount,
                       (SELECT COUNT(*) FROM FIBER_CONNECTION x WHERE x.ENCLOSURE_GUID = e.ENCLOSURE_GUID AND x.CONN_TYPE = 'SPLICE') AS SpliceCount,
                       (SELECT COUNT(*) FROM FIBER_CONNECTION x WHERE x.ENCLOSURE_GUID = e.ENCLOSURE_GUID AND x.CONN_TYPE = 'PARKED') AS ParkedCount,
                       (SELECT COUNT(*) FROM FIELD_PHOTO      p WHERE p.RECORD_GUID = e.ENCLOSURE_GUID AND p.IS_DELETED = 0) AS PhotoCount,
                       e.UPDATED_AT     AS UpdatedAt
                FROM FIBER_ENCLOSURE e
                LEFT JOIN RECORD_STATUS rs ON rs.CODE = NVL(e.RECORD_STATUS, 'ACIK')
                WHERE e.IS_DELETED = 0
                  AND NVL(rs.INCLUDE_IN_MOBILE_SYNC, 1) = 1
                ORDER BY e.UPDATED_AT DESC
                """, cancellationToken: ct))).ToList();

            var isGenel = string.Equals(access.OrgUnitScopeType, "GENEL", StringComparison.OrdinalIgnoreCase);
            var scoped = all.Where(e =>
                e.Username.Equals(requestingUsername, StringComparison.OrdinalIgnoreCase) ||
                (access.CanViewAllInScope && (isGenel || (e.OrgUnitId.HasValue && access.AllowedOrgUnitIds.Contains(e.OrgUnitId.Value))))
            );

            if (latitude.HasValue && longitude.HasValue && radiusMeters.HasValue && radiusMeters.Value > 0)
            {
                var maxDist = radiusMeters.Value;
                scoped = scoped.Where(e =>
                    !e.Latitude.HasValue || !e.Longitude.HasValue ||
                    HaversineMeters(latitude.Value, longitude.Value, e.Latitude.Value, e.Longitude.Value) <= maxDist);
            }

            return scoped.ToList();
        }
        catch (OracleException ex) when (ex.Number is 942 or 904)
        {
            return [];
        }
    }

    public async Task<FiberEnclosureBundleDto?> GetFiberEnclosureBundleAsync(string enclosureGuid, CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            var enc = await conn.QueryFirstOrDefaultAsync<FiberEnclosureBundleDto>(new CommandDefinition("""
                SELECT e.ENCLOSURE_GUID    AS EnclosureGuid,
                       e.CODE              AS Code,
                       e.NAME              AS Name,
                       e.ENCLOSURE_TYPE    AS EnclosureType,
                       e.RACK_HEIGHT_U     AS RackHeightU,
                       e.FLOOR_NAME        AS FloorName,
                       e.ROOM_NAME         AS RoomName,
                       e.GLAND_LAYOUT_JSON AS GlandLayoutJson,
                       e.LATITUDE          AS Latitude,
                       e.LONGITUDE         AS Longitude,
                       e.GEOMETRY_WKT      AS GeometryWkt,
                       e.ORG_UNIT_ID       AS OrgUnitId,
                       e.USERNAME          AS Username,
                       e.NOTES             AS Notes,
                       NVL(e.RECORD_STATUS, 'ACIK') AS RecordStatus,
                       NVL(rs.NAME, NVL(e.RECORD_STATUS, 'ACIK')) AS RecordStatusName,
                       NVL(rs.COLOR_HEX, '#2563EB') AS RecordStatusColor,
                       e.CAPTURED_AT       AS CapturedAt,
                       e.UPDATED_AT        AS UpdatedAt
                FROM FIBER_ENCLOSURE e
                LEFT JOIN RECORD_STATUS rs ON rs.CODE = NVL(e.RECORD_STATUS, 'ACIK')
                WHERE e.ENCLOSURE_GUID = :EnclosureGuid AND e.IS_DELETED = 0
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct));

            if (enc is null) return null;

            enc.Cassettes = (await conn.QueryAsync<FiberCassetteDto>(new CommandDefinition("""
                SELECT CASSETTE_GUID AS CassetteGuid, ENCLOSURE_GUID AS EnclosureGuid,
                       ODF_BLOCK_GUID AS OdfBlockGuid,
                       LABEL AS Label, SEQUENCE_NO AS SequenceNo, CAPACITY AS Capacity, NOTES AS Notes
                FROM FIBER_CASSETTE WHERE ENCLOSURE_GUID = :EnclosureGuid ORDER BY SEQUENCE_NO ASC
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.Cables = (await conn.QueryAsync<FiberCableDto>(new CommandDefinition("""
                SELECT CABLE_GUID AS CableGuid, ENCLOSURE_GUID AS EnclosureGuid,
                       LABEL AS Label, DIRECTION AS Direction, FIBER_COUNT AS FiberCount,
                       TUBES_COUNT AS TubesCount, FIBERS_PER_TUBE AS FibersPerTube,
                       COLOR_STANDARD_CODE AS ColorStandardCode, ENTRY_PORT_ID AS EntryPortId,
                       TARGET_ODF_BLOCK_GUID AS TargetOdfBlockGuid, NOTES AS Notes
                FROM FIBER_CABLE WHERE ENCLOSURE_GUID = :EnclosureGuid ORDER BY DIRECTION ASC, LABEL ASC
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.MidspanBreakouts = (await conn.QueryAsync<FiberMidspanBreakoutDto>(new CommandDefinition("""
                SELECT b.CABLE_GUID AS CableGuid, b.TUBE_NO AS TubeNo, b.FIBER_NO AS FiberNo
                FROM FIBER_MIDSPAN_BREAKOUT b
                JOIN FIBER_CABLE c ON c.CABLE_GUID = b.CABLE_GUID
                WHERE c.ENCLOSURE_GUID = :EnclosureGuid
                ORDER BY b.CABLE_GUID, b.FIBER_NO
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.Splitters = (await conn.QueryAsync<FiberSplitterDto>(new CommandDefinition("""
                SELECT SPLITTER_GUID AS SplitterGuid, ENCLOSURE_GUID AS EnclosureGuid,
                       CASSETTE_GUID AS CassetteGuid, LABEL AS Label, TECH AS Tech,
                       RATIO AS Ratio, LEG_SPEC_JSON AS LegSpecJson
                FROM FIBER_SPLITTER WHERE ENCLOSURE_GUID = :EnclosureGuid ORDER BY LABEL ASC
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.OdfBlocks = (await conn.QueryAsync<FiberOdfBlockDto>(new CommandDefinition("""
                SELECT BLOCK_GUID AS BlockGuid, ENCLOSURE_GUID AS EnclosureGuid,
                       LABEL AS Label, NVL(SHELF_TYPE, 'OFSB') AS ShelfType,
                       FRAME_NO AS FrameNo, SHELF_NO AS ShelfNo,
                       START_U AS StartU, END_U AS EndU,
                       PORT_START AS PortStart, PORT_END AS PortEnd,
                       CASSETTE_CAPACITY_TOTAL AS CassetteCapacityTotal,
                       CONNECTOR_TYPE AS ConnectorType
                FROM FIBER_ODF_BLOCK WHERE ENCLOSURE_GUID = :EnclosureGuid ORDER BY NVL(START_U, 9999), FRAME_NO, SHELF_NO, PORT_START
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.Connections = (await conn.QueryAsync<FiberConnectionDto>(new CommandDefinition("""
                SELECT CONNECTION_GUID AS ConnectionGuid, ENCLOSURE_GUID AS EnclosureGuid,
                       CASSETTE_GUID AS CassetteGuid, SLOT_NUMBER AS SlotNumber,
                       CONN_TYPE AS ConnType, PARK_STATUS AS ParkStatus,
                       A_KIND AS AKind, A_REF_ID AS ARefId, A_SUB_IDX AS ASubIdx, A_SIDE AS ASide,
                       B_KIND AS BKind, B_REF_ID AS BRefId, B_SUB_IDX AS BSubIdx, B_SIDE AS BSide,
                       WORK_ORDER_STATUS AS WorkOrderStatus, NOTES AS Notes, CREATED_AT AS CreatedAt
                FROM FIBER_CONNECTION WHERE ENCLOSURE_GUID = :EnclosureGuid ORDER BY CREATED_AT ASC
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.PlannedConnections = (await conn.QueryAsync<FiberPlannedConnectionDto>(new CommandDefinition("""
                SELECT ID AS Id, WORK_ORDER_ID AS WorkOrderId, ENCLOSURE_GUID AS EnclosureGuid,
                       A_KIND AS AKind, A_REF_ID AS ARefId, A_SUB_IDX AS ASubIdx, A_SIDE AS ASide,
                       B_KIND AS BKind, B_REF_ID AS BRefId, B_SUB_IDX AS BSubIdx, B_SIDE AS BSide,
                       PLANNED_CASSETTE_LABEL AS PlannedCassetteLabel
                FROM FIBER_PLANNED_CONNECTION WHERE ENCLOSURE_GUID = :EnclosureGuid
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.Photos = (await conn.QueryAsync<FieldPhotoDto>(new CommandDefinition("""
                SELECT PHOTO_GUID               AS PhotoGuid,
                       SEQUENCE_NO              AS SequenceNo,
                       FILE_NAME                AS FileName,
                       LOCAL_DEVICE_PATH        AS LocalDevicePath,
                       FILE_SIZE_BYTES          AS FileSizeBytes,
                       MIME_TYPE                AS MimeType,
                       LATITUDE                 AS Latitude,
                       LONGITUDE                AS Longitude,
                       ALTITUDE_METERS          AS AltitudeMeters,
                       ACCURACY_METERS          AS AccuracyMeters,
                       LOCATION_PROVIDER        AS LocationProvider,
                       LOCATION_SOURCE          AS LocationSource,
                       LOCATION_FIX_AGE_SECONDS AS LocationFixAgeSeconds,
                       IS_PRIMARY_LOCATION      AS IsPrimaryLocation,
                       UPLOAD_STATUS            AS UploadStatus,
                       REMOTE_FILE_URL          AS RemoteFileUrl,
                       CAPTURED_AT              AS CapturedAt
                FROM FIELD_PHOTO
                WHERE RECORD_GUID = :EnclosureGuid
                  AND IS_DELETED = 0
                ORDER BY SEQUENCE_NO ASC
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            return enc;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904)
        {
            return null;
        }
    }

    public async Task<FiberEnclosureBundleDto> UpsertFiberEnclosureBundleAsync(
        FiberEnclosureBundleDto bundle,
        string username,
        CancellationToken ct = default)
    {
        var access = await GetUserAccessProfileAsync(username, ct);
        var effectiveOrgId = bundle.OrgUnitId ?? access.OrgUnitId;
        var effectiveScopeType = MapScopeTypeNameToCode(access.OrgUnitScopeType);
        var effectiveUser = string.IsNullOrWhiteSpace(bundle.Username) ? username : bundle.Username;

        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        const string mergeEnc = """
            MERGE INTO FIBER_ENCLOSURE t
            USING (SELECT :EnclosureGuid AS ENCLOSURE_GUID FROM DUAL) s
            ON (t.ENCLOSURE_GUID = s.ENCLOSURE_GUID)
            WHEN MATCHED THEN
                UPDATE SET CODE = :Code, NAME = :Name, ENCLOSURE_TYPE = :EnclosureType,
                           RACK_HEIGHT_U = :RackHeightU, FLOOR_NAME = :FloorName, ROOM_NAME = :RoomName,
                           GLAND_LAYOUT_JSON = :GlandLayoutJson, LATITUDE = :Latitude, LONGITUDE = :Longitude,
                           GEOMETRY_WKT = :GeometryWkt, ORG_UNIT_ID = :OrgUnitId, SCOPE_TYPE = :ScopeType, NOTES = :Notes,
                           RECORD_STATUS = NVL(:RecordStatus, t.RECORD_STATUS),
                           IS_DELETED = 0, UPDATED_AT = SYSTIMESTAMP
            WHEN NOT MATCHED THEN
                INSERT (ENCLOSURE_GUID, CODE, NAME, ENCLOSURE_TYPE, RACK_HEIGHT_U, FLOOR_NAME, ROOM_NAME, GLAND_LAYOUT_JSON,
                        LATITUDE, LONGITUDE, GEOMETRY_WKT, ORG_UNIT_ID, SCOPE_TYPE, USERNAME, NOTES, RECORD_STATUS, CAPTURED_AT, UPDATED_AT)
                VALUES (:EnclosureGuid, :Code, :Name, :EnclosureType, :RackHeightU, :FloorName, :RoomName, :GlandLayoutJson,
                        :Latitude, :Longitude, :GeometryWkt, :OrgUnitId, :ScopeType, :Username, :Notes, NVL(:RecordStatus, 'ACIK'), :CapturedAt, SYSTIMESTAMP)
            """;

        await conn.ExecuteAsync(new CommandDefinition(mergeEnc, new
        {
            bundle.EnclosureGuid,
            bundle.Code,
            bundle.Name,
            EnclosureType = string.IsNullOrWhiteSpace(bundle.EnclosureType) ? "CLOSURE" : bundle.EnclosureType.ToUpperInvariant(),
            bundle.RackHeightU,
            bundle.FloorName,
            bundle.RoomName,
            bundle.GlandLayoutJson,
            bundle.Latitude,
            bundle.Longitude,
            bundle.GeometryWkt,
            OrgUnitId = effectiveOrgId,
            ScopeType = effectiveScopeType,
            Username = effectiveUser,
            bundle.Notes,
            RecordStatus = string.IsNullOrWhiteSpace(bundle.RecordStatus) ? "ACIK" : bundle.RecordStatus.Trim().ToUpperInvariant(),
            CapturedAt = bundle.CapturedAt.UtcDateTime
        }, transaction: tx, cancellationToken: ct));

        try
        {
            await conn.ExecuteAsync(new CommandDefinition(
                "UPDATE FIBER_ENCLOSURE SET GEOMETRY_TYPE = :GeometryType WHERE ENCLOSURE_GUID = :EnclosureGuid",
                new
                {
                    GeometryType = string.IsNullOrWhiteSpace(bundle.GeometryType) ? "POINT" : bundle.GeometryType.Trim().ToUpperInvariant(),
                    bundle.EnclosureGuid
                },
                transaction: tx,
                cancellationToken: ct));
        }
        catch (OracleException ex) when (ex.Number == 904) { /* Migration 34 not yet applied */ }

        // Replace child rows atomically in FK-safe order (cassettes reference ODF blocks)
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_CONNECTION WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_SPLITTER   WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_CASSETTE   WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_ODF_BLOCK  WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_CABLE      WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));

        // Insert ODF blocks BEFORE cassettes so FK_FIBER_CAS_ODF is satisfied
        foreach (var blk in bundle.OdfBlocks)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_ODF_BLOCK (BLOCK_GUID, ENCLOSURE_GUID, LABEL, SHELF_TYPE, FRAME_NO, SHELF_NO, START_U, END_U, PORT_START, PORT_END, CASSETTE_CAPACITY_TOTAL, CONNECTOR_TYPE)
                VALUES (:BlockGuid, :EnclosureGuid, :Label, :ShelfType, :FrameNo, :ShelfNo, :StartU, :EndU, :PortStart, :PortEnd, :CassetteCapacityTotal, :ConnectorType)
                """, new
            {
                blk.BlockGuid,
                bundle.EnclosureGuid,
                blk.Label,
                ShelfType = string.IsNullOrWhiteSpace(blk.ShelfType) ? "OFSB" : blk.ShelfType.ToUpperInvariant(),
                blk.FrameNo,
                blk.ShelfNo,
                blk.StartU,
                blk.EndU,
                blk.PortStart,
                blk.PortEnd,
                blk.CassetteCapacityTotal,
                blk.ConnectorType
            }, transaction: tx, cancellationToken: ct));
        }

        foreach (var cas in bundle.Cassettes)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_CASSETTE (CASSETTE_GUID, ENCLOSURE_GUID, ODF_BLOCK_GUID, LABEL, SEQUENCE_NO, CAPACITY, NOTES)
                VALUES (:CassetteGuid, :EnclosureGuid, :OdfBlockGuid, :Label, :SequenceNo, :Capacity, :Notes)
                """, new { cas.CassetteGuid, bundle.EnclosureGuid, cas.OdfBlockGuid, cas.Label, cas.SequenceNo, cas.Capacity, cas.Notes }, transaction: tx, cancellationToken: ct));
        }

        foreach (var cbl in bundle.Cables)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_CABLE (CABLE_GUID, ENCLOSURE_GUID, LABEL, DIRECTION, FIBER_COUNT, TUBES_COUNT, FIBERS_PER_TUBE, COLOR_STANDARD_CODE, ENTRY_PORT_ID, TARGET_ODF_BLOCK_GUID, NOTES)
                VALUES (:CableGuid, :EnclosureGuid, :Label, :Direction, :FiberCount, :TubesCount, :FibersPerTube, :ColorStandardCode, :EntryPortId, :TargetOdfBlockGuid, :Notes)
                """, new
            {
                cbl.CableGuid,
                bundle.EnclosureGuid,
                cbl.Label,
                Direction = cbl.Direction.ToUpperInvariant(),
                cbl.FiberCount,
                cbl.TubesCount,
                cbl.FibersPerTube,
                ColorStandardCode = string.IsNullOrWhiteSpace(cbl.ColorStandardCode) ? "TIA_598_D" : cbl.ColorStandardCode,
                cbl.EntryPortId,
                cbl.TargetOdfBlockGuid,
                cbl.Notes
            }, transaction: tx, cancellationToken: ct));
        }

        foreach (var brk in bundle.MidspanBreakouts)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_MIDSPAN_BREAKOUT (CABLE_GUID, TUBE_NO, FIBER_NO)
                VALUES (:CableGuid, :TubeNo, :FiberNo)
                """, new { brk.CableGuid, brk.TubeNo, brk.FiberNo }, transaction: tx, cancellationToken: ct));
        }

        foreach (var spl in bundle.Splitters)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_SPLITTER (SPLITTER_GUID, ENCLOSURE_GUID, CASSETTE_GUID, LABEL, TECH, RATIO, LEG_SPEC_JSON)
                VALUES (:SplitterGuid, :EnclosureGuid, :CassetteGuid, :Label, :Tech, :Ratio, :LegSpecJson)
                """, new { spl.SplitterGuid, bundle.EnclosureGuid, spl.CassetteGuid, spl.Label, Tech = spl.Tech.ToUpperInvariant(), spl.Ratio, spl.LegSpecJson }, transaction: tx, cancellationToken: ct));
        }

        foreach (var con in bundle.Connections)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_CONNECTION (
                    CONNECTION_GUID, ENCLOSURE_GUID, CASSETTE_GUID, SLOT_NUMBER, CONN_TYPE, PARK_STATUS,
                    A_KIND, A_REF_ID, A_SUB_IDX, A_SIDE, B_KIND, B_REF_ID, B_SUB_IDX, B_SIDE,
                    WORK_ORDER_STATUS, NOTES, CREATED_AT
                ) VALUES (
                    :ConnectionGuid, :EnclosureGuid, :CassetteGuid, :SlotNumber, :ConnType, :ParkStatus,
                    :AKind, :ARefId, :ASubIdx, :ASide, :BKind, :BRefId, :BSubIdx, :BSide,
                    :WorkOrderStatus, :Notes, :CreatedAt
                )
                """, new
            {
                con.ConnectionGuid,
                bundle.EnclosureGuid,
                con.CassetteGuid,
                con.SlotNumber,
                ConnType = con.ConnType.ToUpperInvariant(),
                con.ParkStatus,
                con.AKind,
                con.ARefId,
                con.ASubIdx,
                con.ASide,
                con.BKind,
                con.BRefId,
                con.BSubIdx,
                con.BSide,
                WorkOrderStatus = string.IsNullOrWhiteSpace(con.WorkOrderStatus) ? "AS_BUILT" : con.WorkOrderStatus.ToUpperInvariant(),
                con.Notes,
                CreatedAt = con.CreatedAt.UtcDateTime
            }, transaction: tx, cancellationToken: ct));
        }

        foreach (var photo in bundle.Photos)
        {
            const string mergePhoto = """
                MERGE INTO FIELD_PHOTO t
                USING (SELECT :PhotoGuid AS PHOTO_GUID FROM DUAL) s
                ON (t.PHOTO_GUID = s.PHOTO_GUID)
                WHEN MATCHED THEN
                    UPDATE SET SEQUENCE_NO = :SequenceNo,
                               FILE_NAME = :FileName,
                               LOCAL_DEVICE_PATH = :LocalDevicePath,
                               FILE_SIZE_BYTES = :FileSizeBytes,
                               LATITUDE = :Latitude,
                               LONGITUDE = :Longitude,
                               IS_PRIMARY_LOCATION = :IsPrimaryLocation,
                               IS_DELETED = 0
                WHEN NOT MATCHED THEN
                    INSERT (
                        PHOTO_GUID, RECORD_GUID, SEQUENCE_NO, FILE_NAME, LOCAL_DEVICE_PATH,
                        FILE_SIZE_BYTES, MIME_TYPE, LATITUDE, LONGITUDE, ALTITUDE_METERS,
                        ACCURACY_METERS, LOCATION_PROVIDER, LOCATION_SOURCE, LOCATION_FIX_AGE_SECONDS,
                        IS_PRIMARY_LOCATION, UPLOAD_STATUS, REMOTE_FILE_URL, CAPTURED_AT, ENTITY_TYPE
                    ) VALUES (
                        :PhotoGuid, :EnclosureGuid, :SequenceNo, :FileName, :LocalDevicePath,
                        :FileSizeBytes, :MimeType, :Latitude, :Longitude, :AltitudeMeters,
                        :AccuracyMeters, :LocationProvider, :LocationSource, :LocationFixAgeSeconds,
                        :IsPrimaryLocation, :UploadStatus, :RemoteFileUrl, :CapturedAt, 'FIBER_ENCLOSURE'
                    )
                """;
            var locSrc = string.IsNullOrWhiteSpace(photo.LocationSource) ||
                         (photo.LocationSource != "LIVE_GPS" && photo.LocationSource != "CACHED_LAST_GOOD" && photo.LocationSource != "NONE")
                ? "LIVE_GPS"
                : photo.LocationSource;
            await conn.ExecuteAsync(new CommandDefinition(mergePhoto, new
            {
                photo.PhotoGuid,
                bundle.EnclosureGuid,
                photo.SequenceNo,
                photo.FileName,
                photo.LocalDevicePath,
                photo.FileSizeBytes,
                MimeType = string.IsNullOrWhiteSpace(photo.MimeType) ? "image/jpeg" : photo.MimeType,
                photo.Latitude,
                photo.Longitude,
                photo.AltitudeMeters,
                photo.AccuracyMeters,
                photo.LocationProvider,
                LocationSource = locSrc,
                photo.LocationFixAgeSeconds,
                IsPrimaryLocation = photo.IsPrimaryLocation ? 1 : 0,
                UploadStatus = string.IsNullOrWhiteSpace(photo.UploadStatus) ? "LOCAL_ONLY" : photo.UploadStatus,
                photo.RemoteFileUrl,
                CapturedAt = photo.CapturedAt == default ? DateTimeOffset.UtcNow.UtcDateTime : photo.CapturedAt.UtcDateTime
            }, transaction: tx, cancellationToken: ct));
        }

        await tx.CommitAsync(ct);
        bundle.Username = effectiveUser;
        bundle.OrgUnitId = effectiveOrgId;
        bundle.UpdatedAt = DateTimeOffset.UtcNow;
        return bundle;
    }

    public async Task<(bool Deleted, bool Forbidden)> DeleteFiberEnclosureAsync(
        string enclosureGuid,
        string requestingUsername,
        CancellationToken ct = default)
    {
        var access = await GetUserAccessProfileAsync(requestingUsername, ct);
        await using var conn = CreateConnection();
        var row = await conn.QueryFirstOrDefaultAsync<(string Username, long? OrgUnitId)?>(new CommandDefinition(
            "SELECT USERNAME, ORG_UNIT_ID FROM FIBER_ENCLOSURE WHERE ENCLOSURE_GUID = :EnclosureGuid AND IS_DELETED = 0",
            new { EnclosureGuid = enclosureGuid }, cancellationToken: ct));

        if (row is null) return (false, false);

        var isOwner = row.Value.Username.Equals(requestingUsername, StringComparison.OrdinalIgnoreCase);
        var isAdminInScope = access.CanDeleteAnyInScope &&
            (row.Value.OrgUnitId == null || access.AllowedOrgUnitIds.Contains(row.Value.OrgUnitId.Value));

        if (!isOwner && !isAdminInScope)
            return (false, true);

        await conn.ExecuteAsync(new CommandDefinition(
            "UPDATE FIBER_ENCLOSURE SET IS_DELETED = 1, UPDATED_AT = SYSTIMESTAMP WHERE ENCLOSURE_GUID = :EnclosureGuid",
            new { EnclosureGuid = enclosureGuid }, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition(
            "UPDATE FIELD_PHOTO SET IS_DELETED = 1 WHERE RECORD_GUID = :EnclosureGuid AND IS_DELETED = 0",
            new { EnclosureGuid = enclosureGuid }, cancellationToken: ct));
        return (true, false);
    }

    public async Task<string> UpdateFiberStatusAsync(
        string enclosureGuid,
        string requestingUsername,
        string recordStatus,
        CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);

        await using var cmd = conn.CreateCommand();
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.CommandText = "PKG_FIELD_TRACK.UPDATE_FIBER_STATUS";
        cmd.BindByName = true;
        cmd.Parameters.Add("p_enclosure_guid", OracleDbType.Varchar2, enclosureGuid, ParameterDirection.Input);
        cmd.Parameters.Add("p_username", OracleDbType.Varchar2, requestingUsername, ParameterDirection.Input);
        cmd.Parameters.Add("p_record_status", OracleDbType.Varchar2, (recordStatus ?? "").Trim().ToUpperInvariant(), ParameterDirection.Input);
        var pStatus = cmd.Parameters.Add("o_status", OracleDbType.Varchar2, 40, null, ParameterDirection.Output);

        await cmd.ExecuteNonQueryAsync(ct);
        return pStatus.Value is Oracle.ManagedDataAccess.Types.OracleString os && !os.IsNull ? os.Value : "ERROR";
    }
}
