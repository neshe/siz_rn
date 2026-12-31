namespace InfoTrack.Api.Models;

public sealed class FiberColorCodeDto
{
    public long Id { get; set; }
    public long StandardId { get; set; }
    public int SeqNo { get; set; }
    public string ColorNameTr { get; set; } = string.Empty;
    public string ColorNameEn { get; set; } = string.Empty;
    public string ShortCode { get; set; } = string.Empty;
    public string HexColor { get; set; } = "#2563EB";
    public string TextColor { get; set; } = "#FFFFFF";
    public string? BorderColor { get; set; }
    public bool HasStripe { get; set; }
    public string? StripeColor { get; set; }
}

public sealed class FiberColorStandardDto
{
    public long Id { get; set; }
    public string Code { get; set; } = "TIA_598_D";
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; } = true;
    public int SortOrder { get; set; }
    public List<FiberColorCodeDto> Colors { get; set; } = [];
}

public sealed class OfdcHeightOptionDto
{
    public long Id { get; set; }
    public int HeightU { get; set; }
    public string Label { get; set; } = string.Empty;
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class OfdcShelfTypeDto
{
    public string Code { get; set; } = "OFSB"; // OFEB | OFBB | OFSB | OTHER
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool HasCassettes { get; set; } = true;
    public bool HasPorts { get; set; } = true;
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class OfdcCapacityOptionDto
{
    public long Id { get; set; }
    public string OptionGroup { get; set; } = "PORT_COUNT"; // PORT_COUNT | CASSETTE_CAP
    public int CapacityVal { get; set; }
    public string Label { get; set; } = string.Empty;
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class FiberCassetteDto
{
    public string CassetteGuid { get; set; } = Guid.NewGuid().ToString("D");
    public string EnclosureGuid { get; set; } = string.Empty;
    public string? OdfBlockGuid { get; set; }
    public string Label { get; set; } = "Kaset 1";
    public int SequenceNo { get; set; } = 1;
    public int Capacity { get; set; } = 12;
    public string? Notes { get; set; }
}

public sealed class FiberCableDto
{
    public string CableGuid { get; set; } = Guid.NewGuid().ToString("D");
    public string EnclosureGuid { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string Direction { get; set; } = "IN"; // IN | OUT | MIDSPAN
    public int FiberCount { get; set; } = 12;
    public int TubesCount { get; set; } = 1;
    public int FibersPerTube { get; set; } = 12;
    public string ColorStandardCode { get; set; } = "TIA_598_D";
    public string? EntryPortId { get; set; }
    public string? TargetOdfBlockGuid { get; set; }
    public string? Notes { get; set; }
}

public sealed class FiberMidspanBreakoutDto
{
    public string CableGuid { get; set; } = string.Empty;
    public int TubeNo { get; set; }
    public int FiberNo { get; set; }
}

public sealed class FiberSplitterDto
{
    public string SplitterGuid { get; set; } = Guid.NewGuid().ToString("D");
    public string EnclosureGuid { get; set; } = string.Empty;
    public string? CassetteGuid { get; set; }
    public string Label { get; set; } = "Splitter 1";
    public string Tech { get; set; } = "PLC"; // PLC | FBT
    public string Ratio { get; set; } = "1:8";
    public string? LegSpecJson { get; set; }
}

public sealed class FiberOdfBlockDto
{
    public string BlockGuid { get; set; } = Guid.NewGuid().ToString("D");
    public string EnclosureGuid { get; set; } = string.Empty;
    public string Label { get; set; } = "ODF Raf 1";
    public string ShelfType { get; set; } = "OFSB"; // OFEB | OFBB | OFSB | OTHER
    public string FrameNo { get; set; } = "1";
    public string ShelfNo { get; set; } = "1";
    public int? StartU { get; set; }
    public int? EndU { get; set; }
    public int PortStart { get; set; } = 0;
    public int PortEnd { get; set; } = 0;
    public int? CassetteCapacityTotal { get; set; }
    public string ConnectorType { get; set; } = "SC/UPC";
}

public sealed class FiberConnectionDto
{
    public string ConnectionGuid { get; set; } = Guid.NewGuid().ToString("D");
    public string EnclosureGuid { get; set; } = string.Empty;
    public string? CassetteGuid { get; set; }
    public int? SlotNumber { get; set; }
    public string ConnType { get; set; } = "SPLICE"; // SPLICE | PARKED | PATCH
    public string? ParkStatus { get; set; } // SPARE | DARK | DAMAGED
    public string AKind { get; set; } = "CABLE_FIBER"; // CABLE_FIBER | ODF_PORT | SPLITTER_IN | SPLITTER_OUT
    public string ARefId { get; set; } = string.Empty;
    public int ASubIdx { get; set; }
    public string? ASide { get; set; } // SIDE_1 | SIDE_2 (for MIDSPAN)
    public string? BKind { get; set; }
    public string? BRefId { get; set; }
    public int? BSubIdx { get; set; }
    public string? BSide { get; set; }
    public string WorkOrderStatus { get; set; } = "AS_BUILT"; // AS_BUILT | CONFIRMED | DEVIATED
    public string? Notes { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class FiberPlannedConnectionDto
{
    public long Id { get; set; }
    public string WorkOrderId { get; set; } = string.Empty;
    public string EnclosureGuid { get; set; } = string.Empty;
    public string AKind { get; set; } = "CABLE_FIBER";
    public string ARefId { get; set; } = string.Empty;
    public int ASubIdx { get; set; }
    public string? ASide { get; set; }
    public string BKind { get; set; } = "CABLE_FIBER";
    public string BRefId { get; set; } = string.Empty;
    public int BSubIdx { get; set; }
    public string? BSide { get; set; }
    public string? PlannedCassetteLabel { get; set; }
}

public sealed class FiberEnclosureBundleDto
{
    public string EnclosureGuid { get; set; } = Guid.NewGuid().ToString("D");
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string EnclosureType { get; set; } = "CLOSURE"; // CLOSURE | ODF
    public int? RackHeightU { get; set; }
    public string? FloorName { get; set; }
    public string? RoomName { get; set; }
    public string? GlandLayoutJson { get; set; }
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public string GeometryType { get; set; } = "POINT";
    public string? GeometryWkt { get; set; }
    public long? OrgUnitId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Notes { get; set; }
    public string RecordStatus { get; set; } = "ACIK";
    public string? RecordStatusName { get; set; }
    public string? RecordStatusColor { get; set; }
    public DateTimeOffset CapturedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<FiberCassetteDto> Cassettes { get; set; } = [];
    public List<FiberCableDto> Cables { get; set; } = [];
    public List<FiberMidspanBreakoutDto> MidspanBreakouts { get; set; } = [];
    public List<FiberSplitterDto> Splitters { get; set; } = [];
    public List<FiberOdfBlockDto> OdfBlocks { get; set; } = [];
    public List<FiberConnectionDto> Connections { get; set; } = [];
    public List<FiberPlannedConnectionDto> PlannedConnections { get; set; } = [];
    public List<FieldPhotoDto> Photos { get; set; } = [];
}

public sealed class FiberEnclosureSummaryDto
{
    public string EnclosureGuid { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string EnclosureType { get; set; } = "CLOSURE";
    public int? RackHeightU { get; set; }
    public string? FloorName { get; set; }
    public string? RoomName { get; set; }
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public string GeometryType { get; set; } = "POINT";
    public long? OrgUnitId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string RecordStatus { get; set; } = "ACIK";
    public string? RecordStatusName { get; set; }
    public string? RecordStatusColor { get; set; }
    public int CassetteCount { get; set; }
    public int CableCount { get; set; }
    public int SpliceCount { get; set; }
    public int ParkedCount { get; set; }
    public int PhotoCount { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
