import java.net.URI

plugins {
    id("com.android.application")
}

// The website the app opens. For your own server: gradlew assembleDebug -PsiteUrl=https://incursion.example.com
val siteUrl = providers.gradleProperty("siteUrl").getOrElse("https://incursion-edge.champion19007.workers.dev").trimEnd('/')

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

        manifestPlaceholders["siteUrl"] = siteUrl
        manifestPlaceholders["siteScheme"] = URI(siteUrl).scheme
        manifestPlaceholders["siteHost"] = URI(siteUrl).host
        // The app's half of the link between app and website; the website's half is
        // /.well-known/assetlinks.json (see README.md).
        resValue(
            "string",
            "asset_statements",
            """[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"web","site":"$siteUrl"}}]""",
        )
    }

    buildFeatures {
        resValues = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
}
