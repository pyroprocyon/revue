package com.revue.identity.infrastructure.email;

import com.revue.identity.application.AccountEmails;
import com.revue.identity.application.MaintainerEmails;

/** Every email that Revue sends, turned on and off together. */
interface Emails extends AccountEmails, MaintainerEmails {
}
