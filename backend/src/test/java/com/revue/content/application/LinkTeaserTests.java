package com.revue.content.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class LinkTeaserTests {

    @Test
    void theTeaserIsNeverTheFirstCardWhenTheReviewerHasOthers() {
        for (long id = 1; id <= 40; id++) {
            var teaser = LinkTeaser.of(reviewer(id, 5));

            assertThat(teaser.question()).as("set %d", id).isNotEqualTo("Question 1?").startsWith("Question ");
        }
    }

    @Test
    void theSameReviewerAlwaysGetsTheSameTeaserAndDifferentReviewersSpreadAcrossCardsTwoToFive() {
        assertThat(LinkTeaser.of(reviewer(7, 5))).isEqualTo(LinkTeaser.of(reviewer(7, 5)));
        var picked = IntStream.rangeClosed(1, 8).mapToObj(id -> LinkTeaser.of(reviewer(id, 5)).question()).distinct();

        assertThat(picked).containsExactlyInAnyOrder("Question 2?", "Question 3?", "Question 4?", "Question 5?");
    }

    @Test
    void setsTooSmallForTheTrialShowTheirTitle() {
        for (int cardCount = 0; cardCount < PublicSetService.TRIAL_CARD_COUNT; cardCount++) {
            assertThat(LinkTeaser.of(reviewer(3, cardCount))).as("%d cards", cardCount)
                .isEqualTo(new LinkTeaser("set-3", "Set 3"));
        }
    }

    private static PublicSetQueries.Reviewer reviewer(long id, int cardCount) {
        var cards = IntStream.rangeClosed(1, cardCount)
            .mapToObj(n -> new TrialCards.TrialCard("card-" + n, "Question " + n + "?", "Answer " + n, null, null))
            .toList();
        var overview = new PublicSetQueries.Overview(
            id,
            "set-" + id,
            "Set " + id,
            "A set for tests.",
            "Revue",
            "Science",
            cardCount,
            false,
            cards.isEmpty() ? null : cards.getFirst().question());
        return new PublicSetQueries.Reviewer(
            overview,
            new TrialCards("Set " + id, "Revue", overview.shareCode(), false, cards),
            OffsetDateTime.parse("2026-12-11T00:00:00Z"));
    }

}
