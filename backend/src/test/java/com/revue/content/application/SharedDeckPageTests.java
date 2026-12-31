package com.revue.content.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Collections;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class SharedDeckPageTests {
    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
        5000 | 5 | 5,000 cards from ana. Try 5 free, no account needed.
        6    | 5 | 6 cards from ana. Try 5 free, no account needed.
        5    | 5 | 5 cards from ana. Try them all free, no account needed.
        4    | 0 | 4 cards from ana.
        1    | 0 | 1 card from ana.
        """)
    void previewTextOffersTheTrialOnlyWhenThereIsOne(long cardCount, int trialCards, String expected) {
        var card = new LinkedDeck.Card("1", "Question?", "Answer", null, null);
        var page = new SharedDeckPage(
            "k7m2qx9a",
            "Biology",
            "ana",
            cardCount,
            null,
            Collections.nCopies(trialCards, card));

        assertThat(page.previewText()).isEqualTo(expected);
    }
}
