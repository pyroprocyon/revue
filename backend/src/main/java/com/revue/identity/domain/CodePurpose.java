package com.revue.identity.domain;

/** What an emailed code allows. The names are stored with each code. */
public enum CodePurpose {
    VERIFY_EMAIL,
    RESET_PASSWORD
}
