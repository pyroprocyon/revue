package com.revue.content.presentation;

import com.revue.content.application.PublicSetService;
import com.revue.shared.presentation.BrowserRoutes;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

/**
 * Lists the pages search engines may index: the home page, the set list and each active set's preview. Google and Bing
 * ignore {@code changefreq} and {@code priority}, so each set states only when its details or cards last changed.
 */
@RestController
class SitemapController {
    private final PublicSetService publicSets;
    private final BrowserRoutes routes;
    private final String siteUrl;

    SitemapController(PublicSetService publicSets, BrowserRoutes routes, @Value("${revue.site-url}") String siteUrl) {
        this.publicSets = publicSets;
        this.routes = routes;
        this.siteUrl = siteUrl;
    }

    @GetMapping(value = "/sitemap.xml", produces = MediaType.APPLICATION_XML_VALUE)
    ResponseEntity<String> sitemap() {
        var xml = new StringBuilder("""
            <?xml version="1.0" encoding="UTF-8"?>
            <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            """);
        appendPage(xml, routes.path("home", Map.of()), null);
        appendPage(xml, routes.path("sets", Map.of()), null);
        for (var set : publicSets.indexedSets()) {
            appendPage(xml, routes.path("setPreview", Map.of("setKey", set.setKey())), set.lastModified());
        }
        xml.append("</urlset>\n");
        return ResponseEntity.ok().cacheControl(CacheControl.noCache()).body(xml.toString());
    }

    private void appendPage(StringBuilder xml, String path, @Nullable OffsetDateTime lastModified) {
        xml.append("  <url><loc>").append(HtmlUtils.htmlEscape(siteUrl + path)).append("</loc>");
        if (lastModified != null) {
            String timestamp = DateTimeFormatter.ISO_OFFSET_DATE_TIME
                .format(lastModified.withOffsetSameInstant(ZoneOffset.UTC).truncatedTo(ChronoUnit.SECONDS));
            xml.append("<lastmod>").append(timestamp).append("</lastmod>");
        }
        xml.append("</url>\n");
    }
}
