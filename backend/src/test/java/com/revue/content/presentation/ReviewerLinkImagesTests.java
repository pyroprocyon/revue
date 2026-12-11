package com.revue.content.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.revue.content.application.LinkTeaser;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class ReviewerLinkImagesTests {
    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};

    private final ReviewerLinkImageDrawing drawing = mock(ReviewerLinkImageDrawing.class);
    private final AtomicInteger typefaceLoads = new AtomicInteger();
    private final ReviewerLinkImages images = new ReviewerLinkImages(() -> {
        typefaceLoads.incrementAndGet();
        return drawing;
    });

    @Test
    void nothingLoadsUntilTheFirstDrawAndKeptImagesAreNotDrawnAgain() {
        assertThat(images.path(teaser("tag-ulan-na"))).startsWith("/api/v1/public-sets/tag-ulan-na/link-image/");
        assertThat(typefaceLoads).hasValue(0);
        when(drawing.jpeg(anyString())).thenReturn(JPEG);

        assertThat(images.jpeg(teaser("tag-ulan-na"))).contains(JPEG);
        assertThat(images.jpeg(teaser("tag-ulan-na"))).contains(JPEG);

        assertThat(typefaceLoads).hasValue(1);
        verify(drawing, times(1)).jpeg(anyString());
    }

    @Test
    void theVersionChangesWithTheQuestionAndNotWithTheSet() {
        var question = new LinkTeaser("tag-ulan-na", "Bakit dalawa yung pangalan?");

        assertThat(images.version(question))
            .isEqualTo(images.version(new LinkTeaser("totoo-ba-yan", question.question())))
            .isNotEqualTo(images.version(new LinkTeaser("tag-ulan-na", "Bakit pinalitan?")))
            .matches("[0-9a-f]{16}");
    }

    @Test
    void the64MostRecentlyUsedImagesAreKept() {
        when(drawing.jpeg(anyString())).thenReturn(JPEG);
        for (int set = 0; set < 64; set++) {
            images.jpeg(teaser("set-" + set));
        }
        images.jpeg(teaser("set-0"));
        images.jpeg(teaser("set-64"));
        verify(drawing, times(65)).jpeg(anyString());

        images.jpeg(teaser("set-0"));
        verify(drawing, times(65)).jpeg(anyString());
        images.jpeg(teaser("set-1"));
        verify(drawing, times(66)).jpeg(anyString());
    }

    @Test
    void failedDrawsAreNotKeptAndFreeTheTurnForTheNextRequest() {
        when(drawing.jpeg(anyString())).thenThrow(new IllegalStateException("No glyphs")).thenReturn(JPEG);

        var tagUlanNa = teaser("tag-ulan-na");
        assertThatIllegalStateException().isThrownBy(() -> images.jpeg(tagUlanNa));

        assertThat(images.jpeg(teaser("tag-ulan-na"))).contains(JPEG);
    }

    @Test
    void typefaceThatFailsToLoadIsTriedAgainOnTheNextRequest() {
        var attempts = new AtomicInteger();
        var retrying = new ReviewerLinkImages(() -> {
            if (attempts.incrementAndGet() == 1) {
                throw new UncheckedIOException(new IOException("Problem reading font data."));
            }
            return drawing;
        });
        when(drawing.jpeg(anyString())).thenReturn(JPEG);

        var tagUlanNa = teaser("tag-ulan-na");
        assertThatExceptionOfType(UncheckedIOException.class).isThrownBy(() -> retrying.jpeg(tagUlanNa));

        assertThat(retrying.jpeg(tagUlanNa)).contains(JPEG);
        assertThat(attempts).hasValue(2);
    }

    @Test
    void whileOneImageDrawsTwoRequestsWaitAndTheNextGetsNothingAtOnce() throws Exception {
        var drawStarted = new CountDownLatch(1);
        var finishDraw = new CountDownLatch(1);
        when(drawing.jpeg(anyString())).thenAnswer(_ -> {
            drawStarted.countDown();
            finishDraw.await(10, TimeUnit.SECONDS);
            return JPEG;
        });
        final var first = request("set-1");
        assertThat(drawStarted.await(5, TimeUnit.SECONDS)).isTrue();
        var waiters = List.of(request("set-2"), request("set-3"));
        await().pollInterval(Duration.ofMillis(5))
            .atMost(Duration.ofSeconds(2))
            .until(() -> waiters.stream().allMatch(waiter -> waiter.thread().getState() == Thread.State.TIMED_WAITING));

        long started = System.nanoTime();
        assertThat(images.jpeg(teaser("set-4"))).isEmpty();
        assertThat(System.nanoTime() - started).isLessThan(TimeUnit.SECONDS.toNanos(1));

        finishDraw.countDown();
        assertThat(first.result().get(10, TimeUnit.SECONDS)).contains(JPEG);
        for (var waiter : waiters) {
            assertThat(waiter.result().get(10, TimeUnit.SECONDS)).contains(JPEG);
        }
    }

    private record Request(Thread thread, FutureTask<Optional<byte[]>> result) {
    }

    private Request request(String setKey) {
        var result = new FutureTask<>(() -> images.jpeg(teaser(setKey)));
        return new Request(Thread.startVirtualThread(result), result);
    }

    private static LinkTeaser teaser(String setKey) {
        return new LinkTeaser(setKey, "Bakit dalawa yung pangalan?");
    }
}
