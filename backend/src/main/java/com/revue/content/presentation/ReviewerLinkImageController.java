package com.revue.content.presentation;

import com.revue.content.application.PublicSetService;
import java.net.URI;
import java.time.Duration;
import java.util.concurrent.Semaphore;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Serves the image a reviewer link shows in chats. A versioned address never changes its image, so crawlers may keep it
 * for a year. An older version redirects to the current one, so a link shared before the cards changed still shows an
 * image.
 */
@RestController
@RequestMapping("/api/v1/public-sets")
class ReviewerLinkImageController {
    private static final Duration KEEP_FOR = Duration.ofDays(365);
    private static final String RETRY_SECONDS = "5";

    private final PublicSetService publicSets;
    private final ReviewerLinkImages images;
    private final Semaphore publicCatalogPermits;

    ReviewerLinkImageController(
        PublicSetService publicSets,
        ReviewerLinkImages images,
        Semaphore publicCatalogPermits) {
        this.publicSets = publicSets;
        this.images = images;
        this.publicCatalogPermits = publicCatalogPermits;
    }

    @GetMapping("/{setKey}/link-image/{version}.jpg")
    ResponseEntity<byte[]> image(@PathVariable String setKey, @PathVariable String version) {
        var read = PublicCatalogRead.attempt(publicCatalogPermits, () -> publicSets.linkTeaser(setKey));
        if (read.isEmpty()) {
            return unavailable();
        }
        var found = read.orElseThrow();
        if (found.isEmpty()) {
            return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        }
        var teaser = found.orElseThrow();
        if (!images.version(teaser).equals(version)) {
            return ResponseEntity.status(HttpStatus.FOUND)
                .cacheControl(CacheControl.noCache())
                .location(URI.create(images.path(teaser)))
                .build();
        }
        return images.jpeg(teaser)
            .map(
                jpeg -> ResponseEntity.ok()
                    .contentType(MediaType.IMAGE_JPEG)
                    .cacheControl(CacheControl.maxAge(KEEP_FOR).cachePublic().immutable())
                    .body(jpeg))
            .orElseGet(ReviewerLinkImageController::unavailable);
    }

    private static ResponseEntity<byte[]> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
            .cacheControl(CacheControl.noStore())
            .header(HttpHeaders.RETRY_AFTER, RETRY_SECONDS)
            .build();
    }
}
