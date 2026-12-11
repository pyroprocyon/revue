package com.revue.content.presentation;

import java.nio.charset.StandardCharsets;
import org.jspecify.annotations.Nullable;
import org.springframework.web.util.HtmlUtils;

/**
 * The title, search description and link-preview text and image that one page sends in its first HTML response. Only a
 * page search engines may index has a canonical URL.
 */
record PageMetadata(
    String title,
    String description,
    String shareTitle,
    String shareDescription,
    ShareImage shareImage,
    @Nullable String canonicalUrl) {

    /** A link-preview image and the text that describes it. */
    record ShareImage(String url, String alt) {
        static final int WIDTH = 1200;
        static final int HEIGHT = 630;
    }

    String toHtml() {
        String tags = """
            <title>%s</title>
            <meta name="description" content="%s" />
            <meta property="og:title" content="%s" />
            <meta property="og:description" content="%s" />
            <meta property="og:image" content="%s" />
            <meta property="og:image:width" content="%d" />
            <meta property="og:image:height" content="%d" />
            <meta property="og:image:alt" content="%s" />
            """.formatted(
            escape(title),
            escape(description),
            escape(shareTitle),
            escape(shareDescription),
            escape(shareImage.url()),
            ShareImage.WIDTH,
            ShareImage.HEIGHT,
            escape(shareImage.alt()));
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
