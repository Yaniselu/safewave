package io.safewave.festival;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.ColumnTransformer;

import java.util.UUID;

/** A point of interest: stage, medical tent, info point, water refill... */
@Entity
@Table(name = "venues")
@Getter
@Setter
public class Venue {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "zone_id")
    private UUID zoneId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private VenueKind kind;
    @Column(nullable = false)
    private String name;
    private String description;
    @Column(nullable = false)
    private double lat;
    @Column(nullable = false)
    private double lng;
    /** Optional building footprint ring, extruded in 3D on the map. */
    @Column(columnDefinition = "jsonb")
    @ColumnTransformer(write = "?::jsonb")
    private String footprint;
    @Column(name = "height_m", nullable = false)
    private int heightM;
    @Column(name = "open_hours")
    private String openHours;
}
