package com.revue.content.presentation;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPOutputStream;

/**
 * The built app page. Its head holds a metadata block between two markers, with the defaults a search page replaces.
 * Its root element holds a content marker where a search page writes text for crawlers that don't run JavaScript.
 */
final class PageDocument {
    private static final String METADATA_MARKER = "<!-- page-metadata -->";
    private static final String CONTENT_MARKER = "<!-- page-content -->";
    private final String beforeMetadata;
    private final String defaultMetadata;
    private final String beforeContent;
    private final String afterContent;

    PageDocument(String html) {
        String[] metadataParts = html.split(METADATA_MARKER, -1);
        String[] contentParts = metadataParts.length == 3 ? metadataParts[2].split(CONTENT_MARKER, -1) : new String[0];
        if (contentParts.length != 2) {
            throw new IllegalStateException(
                "Expected two page metadata markers and one page content marker in the frontend build");
        }
        beforeMetadata = metadataParts[0];
        defaultMetadata = metadataParts[1];
        beforeContent = contentParts[0];
        afterContent = contentParts[1];
    }

    String defaultMetadata() {
        return defaultMetadata;
    }

    Body render(String metadata, String content) {
        return Body.of(beforeMetadata + metadata + beforeContent + content + afterContent);
    }

    /** The page in both encodings the server sends, so a constant page is compressed only once. */
    static final class Body {
        private final byte[] plain;
        private final byte[] gzip;

        private Body(byte[] plain, byte[] gzip) {
            this.plain = plain;
            this.gzip = gzip;
        }

        static Body of(String html) {
            byte[] plain = html.getBytes(StandardCharsets.UTF_8);
            var compressed = new ByteArrayOutputStream();
            try (var gzip = new GZIPOutputStream(compressed)) {
                gzip.write(plain);
            } catch (IOException ex) {
                throw new UncheckedIOException(ex);
            }
            return new Body(plain, compressed.toByteArray());
        }

        byte[] plain() {
            return plain;
        }

        byte[] gzip() {
            return gzip;
        }
    }
}
