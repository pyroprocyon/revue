package com.revue;

import static com.tngtech.archunit.base.DescribedPredicate.describe;
import static com.tngtech.archunit.base.DescribedPredicate.not;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAnyPackage;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.type;
import static com.tngtech.archunit.lang.conditions.ArchConditions.accessTargetWhere;
import static com.tngtech.archunit.lang.conditions.ArchConditions.never;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;
import static org.assertj.core.api.Assertions.assertThat;

import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.AccessTarget.CodeUnitAccessTarget;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaConstructor;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchCondition;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.io.FileWriter;
import java.io.PrintStream;
import java.io.PrintWriter;
import java.io.RandomAccessFile;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Dependency rules apply to every production class, including classes added later. */
class ArchitectureTests {

    private static final JavaClasses PRODUCTION = importOutputOf(RevueApplication.class);

    private static final String COMPOSITION_ROOT = "com.revue";

    private static final String SHARED = "com.revue.shared..";

    private static final String[] ADAPTER_LAYERS = {"infrastructure", "presentation"};

    private static final Set<String> FILE_TYPES = Set.of(
        File.class.getName(),
        FileDescriptor.class.getName(),
        FileInputStream.class.getName(),
        FileOutputStream.class.getName(),
        FileReader.class.getName(),
        FileWriter.class.getName(),
        RandomAccessFile.class.getName());

    private static final DescribedPredicate<JavaClass> JDK_ADAPTER_TYPE = resideInAnyPackage(
        "java.sql..",
        "java.net.http..",
        "java.nio.file..")
        .or(describe("a file-backed java.io type", candidate -> FILE_TYPES.contains(candidate.getName())));

    private static final ArchCondition<JavaClass> AVOID_FILE_PRINTERS = never(
        accessTargetWhere(
            describe(
                "opens a print stream or writer by filename",
                access -> access.getTarget() instanceof CodeUnitAccessTarget target
                    && target.getName().equals(JavaConstructor.CONSTRUCTOR_NAME)
                    && (target.getOwner().isEquivalentTo(PrintStream.class)
                        || target.getOwner().isEquivalentTo(PrintWriter.class))
                    && target.getRawParameterTypes().getFirst().isEquivalentTo(String.class))));

    static JavaClasses importOutputOf(Class<?> anchor) {
        return new ClassFileImporter().importUrl(anchor.getProtectionDomain().getCodeSource().getLocation());
    }

    @Test
    void everyClassLivesInModuleLayersOrTheCompositionRoot() {
        checkPlacement(PRODUCTION);
    }

    static void checkPlacement(JavaClasses importedClasses) {
        var implementationClasses = importedClasses.that(
            describe(
                "classes other than package metadata",
                candidate -> !candidate.getSimpleName().equals("package-info")));
        classes().that()
            .resideOutsideOfPackage(COMPOSITION_ROOT)
            .should()
            .resideInAnyPackage(
                "com.revue.*.domain..",
                "com.revue.*.application..",
                "com.revue.*.infrastructure..",
                "com.revue.*.presentation..")
            .check(implementationClasses);
        classes().that()
            .resideInAPackage(COMPOSITION_ROOT)
            .and()
            .areTopLevelClasses()
            .should()
            .beMetaAnnotatedWith(Configuration.class)
            .check(implementationClasses);
        noClasses().that()
            .resideOutsideOfPackage(COMPOSITION_ROOT)
            .should()
            .dependOnClassesThat()
            .resideInAPackage(COMPOSITION_ROOT)
            .check(implementationClasses);
    }

    @Test
    void domainsDependOnlyOnTheirOwnModelsAndTheJavaLibrary() {
        checkDomainDependencies(PRODUCTION);
    }

    static void checkDomainDependencies(JavaClasses importedClasses) {
        for (String context : contextsWithLayer(importedClasses, "domain")) {
            String domain = "com.revue." + context + ".domain..";
            classes().that()
                .resideInAPackage(domain)
                .should()
                .onlyDependOnClassesThat(
                    resideInAnyPackage("java..", domain, "org.jspecify.annotations..").and(not(JDK_ADAPTER_TYPE)))
                .andShould(AVOID_FILE_PRINTERS)
                .check(importedClasses);
        }
    }

    @Test
    void applicationUseCasesDoNotDependOnAdapters() {
        checkApplicationDependencies(PRODUCTION);
    }

    static void checkApplicationDependencies(JavaClasses importedClasses) {
        for (String context : contextsWithLayer(importedClasses, "application")) {
            String ownContext = "com.revue." + context;
            classes().that()
                .resideInAPackage(ownContext + ".application..")
                .should()
                .onlyDependOnClassesThat(
                    resideInAnyPackage(
                        "java..",
                        ownContext + ".application..",
                        ownContext + ".domain..",
                        "org.jspecify.annotations..").and(not(JDK_ADAPTER_TYPE))
                        .or(type(Service.class))
                        .or(type(Transactional.class))
                        .or(type(Propagation.class))
                        .or(type(Isolation.class)))
                .andShould(AVOID_FILE_PRINTERS)
                .check(importedClasses);
        }
    }

    private static Set<String> contextsWithLayer(JavaClasses importedClasses, String layer) {
        Set<String> contexts = new TreeSet<>();
        for (JavaClass candidate : importedClasses.that(resideInAPackage("com.revue.*." + layer + ".."))) {
            contexts.add(candidate.getPackageName().split("\\.")[2]);
        }
        assertThat(contexts).as("contexts containing %s classes", layer).isNotEmpty();
        return contexts;
    }

    @Test
    void integrationLibrariesStayInsideTheirAdapters() {
        noClasses().that()
            .resideOutsideOfPackage("..infrastructure.persistence..")
            .should()
            .dependOnClassesThat()
            .resideInAnyPackage("jakarta.persistence..", "org.hibernate..", "org.springframework.data..")
            .check(PRODUCTION);
        noClasses().that()
            .resideOutsideOfPackage("..infrastructure.fsrs..")
            .should()
            .dependOnClassesThat()
            .resideInAPackage("io.github.openspacedrepetition..")
            .check(PRODUCTION);
        noClasses().that()
            .resideOutsideOfPackage("..infrastructure.files..")
            .should()
            .dependOnClassesThat()
            .resideInAPackage("org.yaml..")
            .check(PRODUCTION);
        classes().that()
            .areAnnotatedWith("org.springframework.web.bind.annotation.RestController")
            .should()
            .resideInAPackage("..presentation..")
            .check(PRODUCTION);
        checkAdapterDependencies(PRODUCTION);
    }

    static void checkAdapterDependencies(JavaClasses importedClasses) {
        noClasses().that()
            .resideInAPackage("..presentation..")
            .should()
            .dependOnClassesThat()
            .resideInAnyPackage("..domain..", "..infrastructure..")
            .check(importedClasses);
        noClasses().that()
            .resideOutsideOfPackage("..infrastructure..")
            .should()
            .dependOnClassesThat()
            .resideInAnyPackage(
                "org.springframework.security..",
                "org.springframework.session..",
                "org.springframework.mail..",
                "jakarta.mail..")
            .check(importedClasses);
        noClasses().that()
            .resideInAPackage("..infrastructure..")
            .should()
            .dependOnClassesThat()
            .resideInAPackage("..presentation..")
            .check(importedClasses);
    }

    @Test
    void sharedCodeDependsOnNoModuleAndServesOnlyItsOwnLayer() {
        checkSharedDependencies(PRODUCTION);
    }

    static void checkSharedDependencies(JavaClasses importedClasses) {
        noClasses().that()
            .resideInAPackage(SHARED)
            .should()
            .dependOnClassesThat(resideInAPackage("com.revue..").and(not(resideInAPackage(SHARED))))
            .allowEmptyShould(true)
            .check(importedClasses);
        classes().that()
            .resideInAPackage(SHARED)
            .should()
            .resideInAnyPackage("com.revue.shared.infrastructure..", "com.revue.shared.presentation..")
            .allowEmptyShould(true)
            .check(importedClasses);
        for (String layer : ADAPTER_LAYERS) {
            noClasses().that()
                .resideOutsideOfPackage("com.revue.*." + layer + "..")
                .should()
                .dependOnClassesThat()
                .resideInAPackage("com.revue.shared." + layer + "..")
                .allowEmptyShould(true)
                .check(importedClasses);
        }
    }

    @Test
    void contextsDoNotReachIntoEachOther() {
        checkModuleIsolation(PRODUCTION);
    }

    static void checkModuleIsolation(JavaClasses importedClasses) {
        slices().matching("com.revue.(*)..")
            .should()
            .notDependOnEachOther()
            .ignoreDependency(
                resideInAPackage("com.revue.*.infrastructure.."),
                resideInAPackage("com.revue.shared.infrastructure.."))
            .ignoreDependency(
                resideInAPackage("com.revue.*.presentation.."),
                resideInAPackage("com.revue.shared.presentation.."))
            .check(importedClasses);
    }
}
