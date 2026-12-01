allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
// Some older plugins (for example file_picker 8.x) still compile against an
// Android SDK lower than the one their AndroidX dependencies require. Raise
// those library modules to the SDK the app compiles against so the build does
// not depend on every plugin being up to date. Must be registered before the
// evaluationDependsOn block below, which triggers evaluation.
subprojects {
    afterEvaluate {
        val library = extensions.findByType(com.android.build.api.dsl.LibraryExtension::class.java)
        if (library != null && (library.compileSdk ?: 0) < 36) {
            library.compileSdk = 36
        }
    }
}
subprojects {
    project.evaluationDependsOn(":app")
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
