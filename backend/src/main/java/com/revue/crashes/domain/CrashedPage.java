package com.revue.crashes.domain;

import java.time.LocalDate;

/** What one total counts: error screens on a Manila day, by the kind of page and the frontend build it ran. */
public record CrashedPage(LocalDate day, String page, String build) {
}
