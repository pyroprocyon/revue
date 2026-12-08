package com.revue.content.presentation;

import java.nio.charset.StandardCharsets;
import org.jspecify.annotations.Nullable;
import org.springframework.web.util.HtmlUtils;

/**
 * The title, search description and link-preview text that one page sends in its first HTML response. Only a page
 * search engines may index has a canonical URL.
 */
record PageMetadata(
    String title,
    String description,
    String shareTitle,
    String shareDescription,
    @Nullable String canonicalUrl) {

    String toHtml() {
        String tags = """
            <title>%s</title>
            <meta name="description" content="%s" />
            <meta property="og:title" content="%s" />
            <meta property="og:description" content="%s" />
            """.formatted(escape(title), escape(description), escape(shareTitle), escape(shareDescription));
        return canonicalUrl == null ? tags : tags + canonicalTags(canonicalUrl);
    }

    static String canonicalTags(String url) {
        return """
            <link rel="canonical" href="%1$s" />
            <meta property="og:url" content="%1$s" />
            """.formatted(escape(url));
    }

    static String escape(String text) {
        return HtmlUtils.htmlEscape(text, StandardCharsets.UTF_8.name());
    }
}
