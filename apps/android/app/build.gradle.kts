plugins {
    id("com.android.application")
}

// The website the app opens. Change it here when Incursion moves to its own domain, and serve
// apps/web/public/.well-known/assetlinks.json from the new one.
val siteHost = "qwertyqas-edge.champion19007.workers.dev"

android {
    namespace = "com.incursion.app"
    compileSdk = 36

    defaultConfig {
        // The Play Store id: it can never change once the app is published.
        applicationId = "com.incursion.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"

        manifestPlaceholders["siteHost"] = siteHost
        // Tells Android this app and the website belong together, so the site opens full screen
        // with no browser bar. The website says the same in .well-known/assetlinks.json.
        resValue(
            "string",
            "asset_statements",
            """[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"web","site":"https://$siteHost"}}]""",
        )
    }

    buildFeatures {
        resValues = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.6.2")
}
