package com.revue.content.application;

import java.util.List;

/** One titled group on the public reviewer list, such as a subject, with its reviewers ordered by title. */
public record ReviewerGroup(String title, List<PublicSetSummary> reviewers) {
}
