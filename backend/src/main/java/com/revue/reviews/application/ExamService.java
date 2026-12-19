package com.revue.reviews.application;

import com.revue.reviews.application.ExamStore.CoveredCard;
import com.revue.reviews.application.ExamStore.Exam;
import com.revue.reviews.application.ExamStore.ExamField;
import com.revue.reviews.application.ExamStore.Forecast;
import com.revue.reviews.application.ExamStore.WaitingCards;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.domain.ExamName;
import com.revue.reviews.domain.ExamType;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.OptionalDouble;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** A learner's dated exams on Manila calendar days. Changes run under the learner's lock, like deck changes. */
@Service
public class ExamService {
    public static final int MAX_EXAMS_PER_LEARNER = 100;
    private static final int MAX_COVERED = DeckService.MAX_DECKS_PER_LEARNER
        + LibraryService.MAX_SAVED_SETS_PER_LEARNER;
    private static final int DAYS_THAT_SHOW_STUDY_DONE = 1;
    /** At the limit the newest forecast is replaced, so the first ones and the current one always stay. */
    private static final int MAX_FORECASTS_PER_EXAM = 20;
    private static final Set<ExamField> FORECAST_FIELDS = Set.of(ExamField.DATE, ExamField.DECKS);
    private final LearnerAccess learners;
    private final ExamStore store;
    private final DailyReviewScheduler scheduler;
    private final Clock clock;

    public ExamService(LearnerAccess learners, ExamStore store, DailyReviewScheduler scheduler, Clock clock) {
        this.learners = learners;
        this.store = store;
        this.scheduler = scheduler;
        this.clock = clock;
    }

    /** An exam as the learner entered it, before it is checked. */
    public record ExamDraft(
        @Nullable String name,
        @Nullable LocalDate date,
        @Nullable ExamType type,
        @Nullable List<@Nullable String> covers) {
    }

    /** A saved exam with the Manila days until it. The count is negative once the exam has passed. */
    public record DatedExam(UUID id, String name, LocalDate date, ExamType type, long daysLeft, List<String> covers) {
    }

    /** Unstarted cards waiting for the exam, and how many new cards can start before it. */
    public record NewCards(long waiting, long startable, int dailyLimit) {
    }

    /**
     * What Today says about every exam on the nearest exam day together. New cards are absent on exam day, when none
     * can start before it, and otherwise also count later exams within the exam-first window, whose cards need the
     * same allowance. Study done is present only the day before and on exam day.
     */
    public record NearestExamDay(LocalDate date, @Nullable NewCards newCards, ExamStore.@Nullable StudyDone studyDone) {
    }

    /** The nearest exam day that new cards can still start before, with that day's own cards. */
    public record NextStartDay(LocalDate date, NewCards newCards) {
    }

    /**
     * The learner's exams, earliest first, with everything the exam form can cover. A new date runs from {@code today}
     * through {@code latestDate}.
     */
    public record Exams(
        LocalDate today,
        LocalDate latestDate,
        List<DatedExam> exams,
        List<ExamStore.Choice> choices,
        @Nullable NearestExamDay nearest,
        @Nullable NextStartDay nextStartDay) {
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Exams exams() {
        return read(learners.current(), today());
    }

    /** Creates the exam or replaces it, so an exact retry leaves one exam. */
    @Transactional
    public Exams save(UUID id, ExamDraft draft) {
        String name = checkedName(draft.name());
        List<String> covers = checkedCovers(draft.covers());
        if (draft.type() == null || draft.date() == null) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_EXAM);
        }
        var exam = new Exam(id, name, draft.date(), draft.type(), covers);
        UUID learner = learners.lockCurrent();
        Instant now = clock.instant();
        LocalDate today = DailyReviewScheduler.studyDate(now);
        List<Exam> saved = store.exams(learner);
        Optional<Exam> previous = saved.stream().filter(other -> other.id().equals(id)).findFirst();
        boolean keepsDate = previous.map(Exam::date).filter(exam.date()::equals).isPresent();
        if (!keepsDate && (exam.date().isBefore(today) || exam.date().isAfter(latestDate(today)))) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_DATE);
        }
        if (previous.isEmpty() && saved.size() >= MAX_EXAMS_PER_LEARNER) {
            throw new ExamProblem(ExamProblem.Kind.EXAM_LIMIT);
        }
        store.save(learner, exam, previous);
        boolean needsForecast = previous.isEmpty()
            || !Collections.disjoint(exam.changesFrom(previous.get()), FORECAST_FIELDS);
        if (needsForecast && !exam.date().isBefore(today)) {
            store.addForecast(learner, id, forecast(learner, exam, now), MAX_FORECASTS_PER_EXAM);
        }
        return read(learner, today);
    }

    private Forecast forecast(UUID learner, Exam exam, Instant now) {
        List<CoveredCard> cards = store.coveredCards(learner, exam.id(), DailyReviewScheduler.PROFILE);
        OptionalDouble recall = cards.stream()
            .map(CoveredCard::memory)
            .filter(Objects::nonNull)
            .mapToDouble(memory -> scheduler.recallOn(exam.date(), memory))
            .average();
        return new Forecast(
            now,
            exam.date(),
            ChronoUnit.DAYS.between(DailyReviewScheduler.studyDate(now), exam.date()),
            exam.covers(),
            cards.size(),
            cards.stream().filter(card -> !card.reviewed() && !card.paused()).count(),
            cards.stream().filter(CoveredCard::reviewed).count(),
            recall.isPresent() ? recall.getAsDouble() : null,
            DailyReviewScheduler.PROFILE);
    }

    /** Removes the exam. Removing it again changes nothing. */
    @Transactional
    public Exams remove(UUID id) {
        UUID learner = learners.lockCurrent();
        store.remove(learner, id);
        return read(learner, today());
    }

    private Exams read(UUID learner, LocalDate today) {
        List<DatedExam> exams = store.exams(learner).stream().map(exam -> dated(exam, today)).toList();
        List<LocalDate> days = exams.stream()
            .map(DatedExam::date)
            .filter(day -> !day.isBefore(today))
            .distinct()
            .toList();
        if (days.isEmpty()) {
            return new Exams(today, latestDate(today), exams, store.choices(learner), null, null);
        }
        LocalDate nearestDay = days.getFirst();
        LocalDate firstStartDay = days.stream().filter(today::isBefore).findFirst().orElse(null);
        var waiting = firstStartDay == null
            ? null
            : store.waitingCards(learner, firstStartDay, windowEnd(firstStartDay, today), today);
        var nearest = new NearestExamDay(
            nearestDay,
            waiting == null || nearestDay.equals(today) ? null : newCardsInDateOrder(waiting, nearestDay, today),
            ChronoUnit.DAYS.between(today, nearestDay) > DAYS_THAT_SHOW_STUDY_DONE
                ? null
                : store.studyDone(learner, nearestDay));
        var nextStartDay = waiting == null
            ? null
            : new NextStartDay(
                firstStartDay,
                new NewCards(
                    waiting.byDay().getOrDefault(firstStartDay, 0L),
                    waiting.pace().startableBefore(firstStartDay, today),
                    waiting.pace().dailyLimit()));
        return new Exams(today, latestDate(today), exams, store.choices(learner), nearest, nextStartDay);
    }

    private static LocalDate windowEnd(LocalDate firstStartDay, LocalDate today) {
        LocalDate twoWeeksOut = today.plusDays(ReviewStore.EXAM_FIRST_DAYS);
        return firstStartDay.isAfter(twoWeeksOut) ? firstStartDay : twoWeeksOut;
    }

    /**
     * Adds up the cards each exam day needs, in date order, as exam-first order serves them. The day that leaves the
     * most cards unstarted gives the count; with none left over, the nearest day does.
     */
    private static NewCards newCardsInDateOrder(WaitingCards waiting, LocalDate nearestDay, LocalDate today) {
        var pace = waiting.pace();
        var result = new NewCards(
            waiting.byDay().getOrDefault(nearestDay, 0L),
            pace.startableBefore(nearestDay, today),
            pace.dailyLimit());
        long needed = 0;
        long largestShortfall = 0;
        for (var day : waiting.byDay().entrySet()) {
            needed += day.getValue();
            long startable = pace.startableBefore(day.getKey(), today);
            if (needed - startable > largestShortfall) {
                largestShortfall = needed - startable;
                result = new NewCards(needed, startable, pace.dailyLimit());
            }
        }
        return result;
    }

    private static DatedExam dated(Exam exam, LocalDate today) {
        return new DatedExam(
            exam.id(),
            exam.name(),
            exam.date(),
            exam.type(),
            ChronoUnit.DAYS.between(today, exam.date()),
            exam.covers());
    }

    private static LocalDate latestDate(LocalDate today) {
        return today.plusYears(1);
    }

    private LocalDate today() {
        return DailyReviewScheduler.studyDate(clock.instant());
    }

    private static String checkedName(@Nullable String name) {
        try {
            return new ExamName(name).value();
        } catch (IllegalArgumentException invalid) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_EXAM, invalid);
        }
    }

    private static List<String> checkedCovers(@Nullable List<@Nullable String> covers) {
        if (covers == null
            || covers.isEmpty()
            || covers.size() > MAX_COVERED
            || covers.stream().anyMatch(Objects::isNull)
            || new HashSet<>(covers).size() < covers.size()) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_EXAM);
        }
        return List.copyOf(covers);
    }
}
