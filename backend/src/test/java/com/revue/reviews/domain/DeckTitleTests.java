package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class DeckTitleTests {
    @ParameterizedTest
    @ValueSource(ints = {' ', 0xA0, 0x200B, 0x2060, 0x2800, 0x3164})
    void titleThatShowsNothingIsRejected(int invisible) {
        String title = Character.toString(invisible).repeat(2);

        assertThatIllegalArgumentException().isThrownBy(() -> new DeckTitle(title));
    }

    /** A family emoji and some Persian words hold zero-width characters between visible ones. */
    @ParameterizedTest
    @ValueSource(strings = {"5", "👨\u200D👩\u200D👧", "می\u200Cخواهم"})
    void titleWithVisibleCharactersKeepsItsInvisibleOnes(String title) {
        assertThat(new DeckTitle(title).value()).isEqualTo(title);
    }
}
