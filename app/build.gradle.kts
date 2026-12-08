plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val appVersionName: String = (findProperty("versionName") as String?) ?: "1.0.0"
val appVersionCode: Int = ((findProperty("versionCode") as String?) ?: "1").toInt()

android {
    namespace = "com.heptadecath.labviewer"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.heptadecath.labviewer"
        minSdk = 29
        targetSdk = 34
        versionCode = appVersionCode
        versionName = appVersionName
        // Нативного кода в приложении нет (рендер: WebView + Three.js), фильтр ABI — для строгого arm64-v8a.
        ndk { abiFilters += "arm64-v8a" }
    }

    // Публичный ключ подписи для тестовых сборок (см. README, раздел «Подпись»).
    signingConfigs {
        create("release") {
            storeFile = rootProject.file("keystore/lab-viewer.jks")
            storePassword = "labviewer"
            keyAlias = "labviewer"
            keyPassword = "labviewer"
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = false
        }
        debug {
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}")
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
}
