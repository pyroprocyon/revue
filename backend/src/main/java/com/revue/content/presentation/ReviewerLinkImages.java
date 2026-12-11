package com.revue.content.presentation;

import com.revue.content.application.LinkTeaser;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Each reviewer's link image, kept for its most recently shared reviewers. An image's address carries a version made
 * from its design and teaser question, so a crawler that cached an old image fetches the new one after the cards
 * change.
 *
 * <p>One image is drawn at a time. On the instance's 0.15 CPU, a draw takes 0.1 to 0.3 seconds and allocates about
 * 13 MB. Two more requests may wait up to 5 seconds for their turn; others get nothing at once, and the crawler asks
 * again later. The typeface and the shared background load on the first draw, so the first image after a restart takes
 * about 2.3 seconds, instead of the typeface adding about 0.7 seconds to every startup.
 */
@Component
class ReviewerLinkImages {
    private static final Logger LOG = LoggerFactory.getLogger(ReviewerLinkImages.class);
    /** Change this with the drawing, because crawlers keep the picture at an image address for a year. */
    private static final String DESIGN_REVISION = "1";
    private static final int VERSION_LENGTH = 16;
    private static final int KEPT_IMAGES = 64;
    private static final Duration DRAW_WAIT = Duration.ofSeconds(5);
    private static final int WAITING_DRAWS = 2;
    private static final String EVENT_NAME = "event.name";
    private static final String EVENT_OUTCOME = "event.outcome";
    private static final String DRAW_EVENT = "catalog.link_image_draw";
    private static final String SET_KEY = "catalog.set_key";

    private final Supplier<ReviewerLinkImageDrawing> newDrawing;
    private final Semaphore drawPermit = new Semaphore(1, true);
    private final Semaphore waitingTurns = new Semaphore(WAITING_DRAWS);
    private @Nullable ReviewerLinkImageDrawing drawing;
    private final Map<String, byte[]> kept = Collections.synchronizedMap(new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, byte[]> eldest) {
            return size() > KEPT_IMAGES;
        }
    });

    @Autowired
    ReviewerLinkImages() {
        this(ReviewerLinkImageDrawing::bundled);
    }

    ReviewerLinkImages(Supplier<ReviewerLinkImageDrawing> newDrawing) {
        this.newDrawing = newDrawing;
    }

    String path(LinkTeaser teaser) {
        return "/api/v1/public-sets/" + teaser.setKey() + "/link-image/" + version(teaser) + ".jpg";
    }

    String version(LinkTeaser teaser) {
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            digest.update((DESIGN_REVISION + "\n" + teaser.question()).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest.digest()).substring(0, VERSION_LENGTH);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is unavailable", ex);
        }
    }

    /** The image as a JPEG, or nothing when other images are being drawn and two more wait their turn. */
    Optional<byte[]> jpeg(LinkTeaser teaser) {
        String key = teaser.setKey() + "/" + version(teaser);
        byte[] image = kept.get(key);
        if (image != null) {
            return Optional.of(image);
        }
        if (!takeDrawTurn()) {
            LOG.atWarn()
                .addKeyValue(EVENT_NAME, DRAW_EVENT)
                .addKeyValue(EVENT_OUTCOME, "skipped")
                .addKeyValue("event.reason", "busy")
                .addKeyValue(SET_KEY, teaser.setKey())
                .log("Link image not drawn because other drawings were in progress");
            return Optional.empty();
        }
        try {
            byte[] drawn = kept.get(key);
            if (drawn == null) {
                drawn = draw(teaser);
                kept.put(key, drawn);
            }
            return Optional.of(drawn);
        } finally {
            drawPermit.release();
        }
    }

    private boolean takeDrawTurn() {
        try {
            if (drawPermit.tryAcquire(0, TimeUnit.NANOSECONDS)) {
                return true;
            }
            if (!waitingTurns.tryAcquire()) {
                return false;
            }
            try {
                return drawPermit.tryAcquire(DRAW_WAIT.toNanos(), TimeUnit.NANOSECONDS);
            } finally {
                waitingTurns.release();
            }
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private byte[] draw(LinkTeaser teaser) {
        long started = System.nanoTime();
        try {
            if (drawing == null) {
                drawing = newDrawing.get();
            }
            byte[] image = drawing.jpeg(teaser.question());
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, DRAW_EVENT)
                .addKeyValue(EVENT_OUTCOME, "success")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .addKeyValue(SET_KEY, teaser.setKey())
                .addKeyValue("catalog.link_image_bytes", image.length)
                .log("Link image drawn");
            return image;
        } catch (RuntimeException | LinkageError | InternalError failure) {
            LOG.atError()
                .addKeyValue(EVENT_NAME, DRAW_EVENT)
                .addKeyValue(EVENT_OUTCOME, "failure")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .addKeyValue(SET_KEY, teaser.setKey())
                .setCause(failure)
                .log("Link image drawing failed");
            throw failure;
        }
    }
}
