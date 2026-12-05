package com.revue.platform.presentation;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Replaces or removes one request header for downstream filters and handlers. */
final class RequestHeaderOverride extends HttpServletRequestWrapper {

    private final String headerName;
    private final @Nullable String headerValue;

    RequestHeaderOverride(HttpServletRequest request, String headerName, @Nullable String headerValue) {
        super(request);
        this.headerName = headerName;
        this.headerValue = headerValue;
    }

    @Override
    public @Nullable String getHeader(String name) {
        return isOverridden(name) ? headerValue : super.getHeader(name);
    }

    @Override
    public Enumeration<String> getHeaders(String name) {
        if (!isOverridden(name)) {
            return super.getHeaders(name);
        }
        return headerValue == null ? Collections.emptyEnumeration() : Collections.enumeration(List.of(headerValue));
    }

    @Override
    public Enumeration<String> getHeaderNames() {
        if (headerValue != null) {
            return super.getHeaderNames();
        }
        List<String> names = Collections.list(super.getHeaderNames());
        names.removeIf(this::isOverridden);
        return Collections.enumeration(names);
    }

    private boolean isOverridden(String name) {
        return headerName.equalsIgnoreCase(name);
    }
}
