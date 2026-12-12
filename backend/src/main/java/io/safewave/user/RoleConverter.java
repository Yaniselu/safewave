package io.safewave.user;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

@Converter(autoApply = true)
public class RoleConverter implements AttributeConverter<Role, Short> {
    @Override public Short convertToDatabaseColumn(Role role) { return role == null ? null : role.id(); }
    @Override public Role convertToEntityAttribute(Short id) { return id == null ? null : Role.fromId(id); }
}
