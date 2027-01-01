package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class SharedDeckNameTests {

    @ParameterizedTest
    @CsvSource({"Si Sir ay GAGO, GAGO", "bobo si Ana, bobo", "b0b0 mo, b0b0", "gagooo, gagooo", "gaaago ka, gaaago",
        "Púta, Púta", "putang ina finals, putang", "this class is sh1t!, sh1t", "bobo1, bobo",
        "Bobo doll ng mga bobo, bobo"})
    void insultIsQuotedAsWritten(String title, String word) {
        assertThat(SharedDeckName.blockedWord(title)).contains(word);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Cell Biology midterms", "Bandura: the Bobo doll experiment",
        "Male anatomy: penis, testis and scrotum", "Moby Dick, chapters 1 to 10", "Lady Gaga and pop culture",
        "Bahagi ng tangga at bahay", "Reproductive system 101", "Nervous system: Broca’s area",
        "Chem 3 & 4: 5$ worth of moles", "第一課", "2027"})
    void wordsThatCoursesUseAreAllowed(String title) {
        assertThat(SharedDeckName.blockedWord(title)).isEmpty();
    }
}
