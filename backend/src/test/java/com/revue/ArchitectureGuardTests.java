package com.revue;

import static org.assertj.core.api.Assertions.assertThatNoException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.revue.identity.ArchitectureUnlayeredFixture;
import com.revue.identity.application.ArchitectureApplicationFixtures;
import com.revue.identity.domain.ArchitectureDomainFixtures;
import com.revue.identity.infrastructure.ArchitectureInfrastructureFixtures;
import com.revue.identity.presentation.ArchitecturePresentationFixtures;
import com.revue.reviews.domain.ReviewRating;
import com.revue.shared.application.ArchitectureSharedUseCase;
import com.revue.shared.infrastructure.ArchitectureSharedFixtures;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import example.ArchitectureOutsideRoot;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/** Run the production rules against test-only examples of allowed and forbidden dependencies. */
class ArchitectureGuardTests {

    @Test
    void theNewDomainCanUseItsOwnValuesJavaAndNullabilityAnnotations() {
        assertThatNoException().isThrownBy(
            () -> ArchitectureTests.checkDomainDependencies(importFixture(ArchitectureDomainFixtures.Value.class)));
    }

    @ParameterizedTest
    @MethodSource("invalidDomainDependencies")
    void theNewDomainRejectsFrameworkAndForeignDomainTypes(Class<?> fixture, String forbiddenType) {
        var classes = importFixture(fixture);
        assertThatThrownBy(() -> ArchitectureTests.checkDomainDependencies(classes)).isInstanceOf(AssertionError.class)
            .hasMessageContaining(forbiddenType);
    }

    static Stream<Arguments> invalidDomainDependencies() {
        return Stream.of(
            Arguments
                .of(ArchitectureDomainFixtures.SecurityLeak.class, "org.springframework.security.core.Authentication"),
            Arguments.of(ArchitectureDomainFixtures.ForeignDomainLeak.class, "com.revue.reviews.domain.ReviewRating"),
            Arguments.of(ArchitectureDomainFixtures.FilenamePrinter.class, "java.io.PrintWriter"),
            Arguments.of(ArchitectureDomainFixtures.FilePrinter.class, "java.io.PrintWriter"),
            Arguments.of(ArchitectureDomainFixtures.FileLeak.class, "java.io.FileInputStream"),
            Arguments.of(ArchitectureDomainFixtures.JdbcLeak.class, "java.sql.Connection"));
    }

    @Test
    void theNewApplicationCanUseItsOwnDomainAndAcceptedSpringAnnotations() {
        assertThatNoException().isThrownBy(
            () -> ArchitectureTests
                .checkApplicationDependencies(importFixture(ArchitectureApplicationFixtures.OwnDomain.class)));
    }

    @ParameterizedTest
    @MethodSource("invalidApplicationDependencies")
    void theNewApplicationRejectsAdaptersTransportAndOtherContexts(Class<?> fixture, String forbiddenType) {
        var classes = importFixture(fixture);
        assertThatThrownBy(() -> ArchitectureTests.checkApplicationDependencies(classes))
            .isInstanceOf(AssertionError.class)
            .hasMessageContaining(forbiddenType);
    }

    static Stream<Arguments> invalidApplicationDependencies() {
        return Stream.of(
            Arguments.of(
                ArchitectureApplicationFixtures.InfrastructureLeak.class,
                "com.revue.identity.infrastructure.SecurityConfig"),
            Arguments.of(ArchitectureApplicationFixtures.PersistenceLeak.class, "jakarta.persistence.EntityManager"),
            Arguments.of(
                ArchitectureApplicationFixtures.SecurityLeak.class,
                "org.springframework.security.core.Authentication"),
            Arguments
                .of(ArchitectureApplicationFixtures.TransportLeak.class, "org.springframework.http.ResponseEntity"),
            Arguments.of(
                ArchitectureApplicationFixtures.ForeignApplicationLeak.class,
                "com.revue.content.application.PublicSetService"),
            Arguments.of(ArchitectureApplicationFixtures.HttpClientLeak.class, "java.net.http.HttpClient"));
    }

    @Test
    void adaptersCanUseApplicationContracts() {
        assertThatNoException().isThrownBy(
            () -> ArchitectureTests.checkAdapterDependencies(
                importAdapterFixture(ArchitectureInfrastructureFixtures.UsesApplicationPort.class)));
    }

    @Test
    void presentationCannotUseTheSecurityPrincipalDirectly() {
        var classes = importAdapterFixture(ArchitecturePresentationFixtures.SecurityLeak.class);
        assertThatThrownBy(() -> ArchitectureTests.checkAdapterDependencies(classes)).isInstanceOf(AssertionError.class)
            .hasMessageContaining("org.springframework.security.core.Authentication");
    }

    @Test
    void infrastructureCannotDependOnPresentation() {
        var classes = importAdapterFixture(ArchitectureInfrastructureFixtures.PresentationLeak.class);
        assertThatThrownBy(() -> ArchitectureTests.checkAdapterDependencies(classes)).isInstanceOf(AssertionError.class)
            .hasMessageContaining(ArchitecturePresentationFixtures.UsesApplication.class.getName());
    }

    @Test
    void layeredClassesConfigurationAndPackageMetadataArePlacedCorrectly() throws ClassNotFoundException {
        var metadata = Class.forName("com.revue.package-info");
        assertThatNoException().isThrownBy(() -> ArchitectureTests.checkPlacement(importPlacementFixture(metadata)));
    }

    @ParameterizedTest
    @MethodSource("misplacedClasses")
    void classesOutsideModuleLayersOrDependingOnTheCompositionRootAreRejected(Class<?> fixture, String rejectedType) {
        var classes = importPlacementFixture(fixture);
        assertThatThrownBy(() -> ArchitectureTests.checkPlacement(classes)).isInstanceOf(AssertionError.class)
            .hasMessageContaining(rejectedType);
    }

    static Stream<Arguments> misplacedClasses() {
        return Stream.of(
            Arguments.of(ArchitectureUnlayeredFixture.class, ArchitectureUnlayeredFixture.class.getName()),
            Arguments.of(ArchitectureRootHelperFixture.class, ArchitectureRootHelperFixture.class.getName()),
            Arguments.of(ArchitectureDomainFixtures.CompositionRootLeak.class, RevueApplication.class.getName()));
    }

    @Test
    void placementChecksAllPackagesInTheCompiledOutput() {
        var output = ArchitectureTests.importOutputOf(ArchitectureOutsideRoot.class);
        assertThatThrownBy(() -> ArchitectureTests.checkPlacement(output)).isInstanceOf(AssertionError.class)
            .hasMessageContaining(ArchitectureOutsideRoot.class.getName());
    }

    @Test
    void domainCanUseInMemoryStreams() {
        ArchitectureTests.checkDomainDependencies(importFixture(ArchitectureDomainFixtures.InMemory.class));
    }

    @Test
    void adaptersCanUseSharedCodeFromTheirOwnLayer() {
        var classes = importSharedFixture(ArchitectureInfrastructureFixtures.UsesSharedInfrastructure.class);
        assertThatNoException().isThrownBy(() -> ArchitectureTests.checkSharedDependencies(classes));
        assertThatNoException().isThrownBy(() -> ArchitectureTests.checkModuleIsolation(classes));
    }

    @ParameterizedTest
    @MethodSource("invalidSharedDependencies")
    void sharedCodeRejectsModuleDependenciesAndOtherLayers(Class<?> fixture, String forbiddenType) {
        var classes = importSharedFixture(fixture);
        assertThatThrownBy(() -> ArchitectureTests.checkSharedDependencies(classes)).isInstanceOf(AssertionError.class)
            .hasMessageContaining(forbiddenType);
    }

    static Stream<Arguments> invalidSharedDependencies() {
        return Stream.of(
            Arguments.of(ArchitectureSharedUseCase.class, ArchitectureSharedUseCase.class.getName()),
            Arguments.of(ArchitectureSharedFixtures.ModuleLeak.class, ArchitectureDomainFixtures.Value.class.getName()),
            Arguments.of(
                ArchitecturePresentationFixtures.SharedInfrastructureLeak.class,
                ArchitectureSharedFixtures.Helper.class.getName()));
    }

    @Test
    void modulesStillCannotUseEachOther() {
        var classes = new ClassFileImporter()
            .importClasses(ArchitectureDomainFixtures.ForeignDomainLeak.class, ReviewRating.class);
        assertThatThrownBy(() -> ArchitectureTests.checkModuleIsolation(classes)).isInstanceOf(AssertionError.class)
            .hasMessageContaining(ReviewRating.class.getName());
    }

    private static JavaClasses importPlacementFixture(Class<?> fixture) {
        return new ClassFileImporter()
            .importClasses(fixture, RevueApplication.class, ArchitectureDomainFixtures.Value.class);
    }

    private static JavaClasses importSharedFixture(Class<?> fixture) {
        return new ClassFileImporter().importClasses(fixture, ArchitectureSharedFixtures.Helper.class);
    }

    private static JavaClasses importAdapterFixture(Class<?> fixture) {
        return new ClassFileImporter().importClasses(
            fixture,
            ArchitecturePresentationFixtures.UsesApplication.class,
            ArchitectureInfrastructureFixtures.UsesApplicationPort.class);
    }

    private static JavaClasses importFixture(Class<?> fixture) {
        return new ClassFileImporter().importClasses(fixture);
    }
}
