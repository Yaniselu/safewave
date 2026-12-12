package io.safewave.festival;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.ColumnTransformer;

import java.util.UUID;

@Entity
@Table(name = "zones")
@Getter
@Setter
public class Zone {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(nullable = false)
    private String code;
    @Column(nullable = false)
    private String name;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ZoneKind kind;
    private String description;
    @Column(nullable = false)
    private int capacity;
    /** GeoJSON-style ring: [[lng, lat], ...] */
    @Column(nullable = false, columnDefinition = "jsonb")
    @ColumnTransformer(write = "?::jsonb")
    private String polygon;
    @Column(name = "center_lat", nullable = false)
    private double centerLat;
    @Column(name = "center_lng", nullable = false)
    private double centerLng;
    @Column(name = "sort_order", nullable = false)
    private int sortOrder;
}
