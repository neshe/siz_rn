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

    public async Task<List<FiberEnclosureSummaryDto>> GetFiberEnclosuresAsync(string requestingUsername, CancellationToken ct = default)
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
                       e.LATITUDE       AS Latitude,
                       e.LONGITUDE      AS Longitude,
                       e.ORG_UNIT_ID    AS OrgUnitId,
                       e.USERNAME       AS Username,
                       (SELECT COUNT(*) FROM FIBER_CASSETTE   c WHERE c.ENCLOSURE_GUID = e.ENCLOSURE_GUID) AS CassetteCount,
                       (SELECT COUNT(*) FROM FIBER_CABLE      k WHERE k.ENCLOSURE_GUID = e.ENCLOSURE_GUID) AS CableCount,
                       (SELECT COUNT(*) FROM FIBER_CONNECTION x WHERE x.ENCLOSURE_GUID = e.ENCLOSURE_GUID AND x.CONN_TYPE = 'SPLICE') AS SpliceCount,
                       (SELECT COUNT(*) FROM FIBER_CONNECTION x WHERE x.ENCLOSURE_GUID = e.ENCLOSURE_GUID AND x.CONN_TYPE = 'PARKED') AS ParkedCount,
                       e.UPDATED_AT     AS UpdatedAt
                FROM FIBER_ENCLOSURE e
                WHERE e.IS_DELETED = 0
                ORDER BY e.UPDATED_AT DESC
                """, cancellationToken: ct))).ToList();

            var isGenel = string.Equals(access.OrgUnitScopeType, "GENEL", StringComparison.OrdinalIgnoreCase);
            return all.Where(e =>
                e.Username.Equals(requestingUsername, StringComparison.OrdinalIgnoreCase) ||
                (access.CanViewAllInScope && (isGenel || (e.OrgUnitId.HasValue && access.AllowedOrgUnitIds.Contains(e.OrgUnitId.Value))))
            ).ToList();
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
                SELECT ENCLOSURE_GUID    AS EnclosureGuid,
                       CODE              AS Code,
                       NAME              AS Name,
                       ENCLOSURE_TYPE    AS EnclosureType,
                       GLAND_LAYOUT_JSON AS GlandLayoutJson,
                       LATITUDE          AS Latitude,
                       LONGITUDE         AS Longitude,
                       GEOMETRY_WKT      AS GeometryWkt,
                       ORG_UNIT_ID       AS OrgUnitId,
                       USERNAME          AS Username,
                       NOTES             AS Notes,
                       CAPTURED_AT       AS CapturedAt,
                       UPDATED_AT        AS UpdatedAt
                FROM FIBER_ENCLOSURE
                WHERE ENCLOSURE_GUID = :EnclosureGuid AND IS_DELETED = 0
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct));

            if (enc is null) return null;

            enc.Cassettes = (await conn.QueryAsync<FiberCassetteDto>(new CommandDefinition("""
                SELECT CASSETTE_GUID AS CassetteGuid, ENCLOSURE_GUID AS EnclosureGuid,
                       LABEL AS Label, SEQUENCE_NO AS SequenceNo, CAPACITY AS Capacity, NOTES AS Notes
                FROM FIBER_CASSETTE WHERE ENCLOSURE_GUID = :EnclosureGuid ORDER BY SEQUENCE_NO ASC
                """, new { EnclosureGuid = enclosureGuid }, cancellationToken: ct))).ToList();

            enc.Cables = (await conn.QueryAsync<FiberCableDto>(new CommandDefinition("""
                SELECT CABLE_GUID AS CableGuid, ENCLOSURE_GUID AS EnclosureGuid,
                       LABEL AS Label, DIRECTION AS Direction, FIBER_COUNT AS FiberCount,
                       TUBES_COUNT AS TubesCount, FIBERS_PER_TUBE AS FibersPerTube,
                       COLOR_STANDARD_CODE AS ColorStandardCode, ENTRY_PORT_ID AS EntryPortId, NOTES AS Notes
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
                       LABEL AS Label, FRAME_NO AS FrameNo, SHELF_NO AS ShelfNo,
                       PORT_START AS PortStart, PORT_END AS PortEnd, CONNECTOR_TYPE AS ConnectorType
                FROM FIBER_ODF_BLOCK WHERE ENCLOSURE_GUID = :EnclosureGuid ORDER BY FRAME_NO, SHELF_NO, PORT_START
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
                           GLAND_LAYOUT_JSON = :GlandLayoutJson, LATITUDE = :Latitude, LONGITUDE = :Longitude,
                           GEOMETRY_WKT = :GeometryWkt, ORG_UNIT_ID = :OrgUnitId, NOTES = :Notes,
                           IS_DELETED = 0, UPDATED_AT = SYSTIMESTAMP
            WHEN NOT MATCHED THEN
                INSERT (ENCLOSURE_GUID, CODE, NAME, ENCLOSURE_TYPE, GLAND_LAYOUT_JSON,
                        LATITUDE, LONGITUDE, GEOMETRY_WKT, ORG_UNIT_ID, USERNAME, NOTES, CAPTURED_AT, UPDATED_AT)
                VALUES (:EnclosureGuid, :Code, :Name, :EnclosureType, :GlandLayoutJson,
                        :Latitude, :Longitude, :GeometryWkt, :OrgUnitId, :Username, :Notes, :CapturedAt, SYSTIMESTAMP)
            """;

        await conn.ExecuteAsync(new CommandDefinition(mergeEnc, new
        {
            bundle.EnclosureGuid,
            bundle.Code,
            bundle.Name,
            EnclosureType = string.IsNullOrWhiteSpace(bundle.EnclosureType) ? "CLOSURE" : bundle.EnclosureType.ToUpperInvariant(),
            bundle.GlandLayoutJson,
            bundle.Latitude,
            bundle.Longitude,
            bundle.GeometryWkt,
            OrgUnitId = effectiveOrgId,
            Username = effectiveUser,
            bundle.Notes,
            CapturedAt = bundle.CapturedAt.UtcDateTime
        }, transaction: tx, cancellationToken: ct));

        // Replace child rows atomically in FK-safe order
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_CONNECTION WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_SPLITTER   WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_ODF_BLOCK  WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_CABLE      WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition("DELETE FROM FIBER_CASSETTE   WHERE ENCLOSURE_GUID = :EnclosureGuid", new { bundle.EnclosureGuid }, transaction: tx, cancellationToken: ct));

        foreach (var cas in bundle.Cassettes)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_CASSETTE (CASSETTE_GUID, ENCLOSURE_GUID, LABEL, SEQUENCE_NO, CAPACITY, NOTES)
                VALUES (:CassetteGuid, :EnclosureGuid, :Label, :SequenceNo, :Capacity, :Notes)
                """, new { cas.CassetteGuid, bundle.EnclosureGuid, cas.Label, cas.SequenceNo, cas.Capacity, cas.Notes }, transaction: tx, cancellationToken: ct));
        }

        foreach (var cbl in bundle.Cables)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_CABLE (CABLE_GUID, ENCLOSURE_GUID, LABEL, DIRECTION, FIBER_COUNT, TUBES_COUNT, FIBERS_PER_TUBE, COLOR_STANDARD_CODE, ENTRY_PORT_ID, NOTES)
                VALUES (:CableGuid, :EnclosureGuid, :Label, :Direction, :FiberCount, :TubesCount, :FibersPerTube, :ColorStandardCode, :EntryPortId, :Notes)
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

        foreach (var blk in bundle.OdfBlocks)
        {
            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO FIBER_ODF_BLOCK (BLOCK_GUID, ENCLOSURE_GUID, LABEL, FRAME_NO, SHELF_NO, PORT_START, PORT_END, CONNECTOR_TYPE)
                VALUES (:BlockGuid, :EnclosureGuid, :Label, :FrameNo, :ShelfNo, :PortStart, :PortEnd, :ConnectorType)
                """, new { blk.BlockGuid, bundle.EnclosureGuid, blk.Label, blk.FrameNo, blk.ShelfNo, blk.PortStart, blk.PortEnd, blk.ConnectorType }, transaction: tx, cancellationToken: ct));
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
        return (true, false);
    }
}
