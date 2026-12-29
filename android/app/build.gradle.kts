plugins { id("com.android.application") }

android {
    namespace = "net.localflix.share"
    compileSdk = 37
    defaultConfig {
        applicationId = "net.localflix.share"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "2.2.0"
    }
    buildTypes {
        // The published APK: phones and TVs. x86_64 is for the emulator.
        release {
            ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
            // Updates install over each other only while the same key signs them: always build releases on the same computer.
            signingConfig = signingConfigs.getByName("debug")
        }
        debug { ndk { abiFilters += listOf("arm64-v8a", "x86_64") } }
    }
}

dependencies { implementation("dev.jdtech.mpv:libmpv:1.1.0") }
