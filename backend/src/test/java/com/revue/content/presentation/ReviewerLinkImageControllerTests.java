package com.revue.content.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.revue.content.application.PublicSetService;
import java.util.concurrent.Semaphore;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;

class ReviewerLinkImageControllerTests {
    private final PublicSetService publicSets = mock(PublicSetService.class);
    private final ReviewerLinkImageDrawing drawing = mock(ReviewerLinkImageDrawing.class);
    private final Semaphore permits = new Semaphore(1);
    private final ReviewerLinkImageController controller = new ReviewerLinkImageController(
        publicSets,
        new ReviewerLinkImages(() -> drawing),
        permits);

    @Test
    void sleepingDatabaseOrTakenCatalogPermitsAnswerRetryLaterWithoutDrawing() {
        when(publicSets.linkTeaser("tag-ulan-na")).thenThrow(new DataAccessResourceFailureException("asleep"));
        assertRetryLater(controller.image("tag-ulan-na", "0123456789abcdef"));

        permits.acquireUninterruptibly();
        assertRetryLater(controller.image("tag-ulan-na", "0123456789abcdef"));
        permits.release();

        assertThat(permits.availablePermits()).isEqualTo(1);
        verifyNoInteractions(drawing);
    }

    private static void assertRetryLater(ResponseEntity<byte[]> response) {
        assertThat(response.getStatusCode().value()).isEqualTo(503);
        assertThat(response.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("5");
        assertThat(response.getHeaders().getCacheControl()).isEqualTo("no-store");
    }
}
