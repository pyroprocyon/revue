package com.revue.content.presentation;

import com.revue.content.application.SharedDeckService;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** A student's shared deck, open to anyone with its link. A link that is off answers 404, as an unknown one does. */
@RestController
class SharedDeckController {
    private final SharedDeckService decks;

    SharedDeckController(SharedDeckService decks) {
        this.decks = decks;
    }

    @GetMapping("/api/v1/shared-decks/{code}")
    ResponseEntity<Object> page(@PathVariable String code) {
        return decks.page(code)
            .map(page -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).<Object>body(page))
            .orElseGet(
                () -> ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .cacheControl(CacheControl.noStore())
                    .body(new LinkOff(decks.isBeingChecked(code))));
    }

    record LinkOff(boolean beingChecked) {
    }
}
