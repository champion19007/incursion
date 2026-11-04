# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Unit tests for the REQUIRE_SECURE_SETTINGS production guard."""

import pytest

from plane.settings.security import is_enabled, production_security_errors

STRONG_KEY = "k7#Qm2!vR9@xL4$wT8^pZ1&cN6*bH3(jF5)dS0-gY2_aE7+uI9=oK4"


def secure_env(**overrides):
    env = {
        "SECRET_KEY": STRONG_KEY,
        "DEBUG": "0",
        "CORS_ALLOWED_ORIGINS": "https://app.example.com",
        "ALLOWED_HOSTS": "api.example.com",
        "WEB_URL": "https://app.example.com",
        "APP_BASE_URL": "https://app.example.com",
    }
    env.update(overrides)
    return {key: value for key, value in env.items() if value is not None}


@pytest.mark.unit
class TestProductionSecurityErrors:
    def test_secure_configuration_passes(self):
        assert production_security_errors(secure_env()) == []

    def test_multiple_https_origins_pass(self):
        env = secure_env(CORS_ALLOWED_ORIGINS="https://app.example.com, https://live.example.com/")
        assert production_security_errors(env) == []

    @pytest.mark.parametrize(
        "secret_key",
        [None, "", "change-this-key-on-deployment", "short", "a" * 64],
    )
    def test_missing_or_weak_secret_key_is_rejected(self, secret_key):
        errors = production_security_errors(secure_env(SECRET_KEY=secret_key))
        assert len(errors) == 1
        assert "SECRET_KEY" in errors[0]

    def test_secret_value_is_never_echoed(self):
        weak = "not-long-enough-secret"
        errors = production_security_errors(secure_env(SECRET_KEY=weak))
        assert all(weak not in error for error in errors)

    @pytest.mark.parametrize("debug", ["1", "true"])
    def test_debug_is_rejected(self, debug):
        errors = production_security_errors(secure_env(DEBUG=debug))
        assert errors == ["DEBUG must be 0."]

    def test_empty_cors_is_rejected(self):
        errors = production_security_errors(secure_env(CORS_ALLOWED_ORIGINS=""))
        assert len(errors) == 1
        assert "CORS_ALLOWED_ORIGINS is empty" in errors[0]

    @pytest.mark.parametrize(
        "origin",
        ["http://app.example.com", "app.example.com", "https://", "https://app.example.com/path"],
    )
    def test_non_https_origin_is_rejected(self, origin):
        env = secure_env(CORS_ALLOWED_ORIGINS=f"https://ok.example.com,{origin}")
        errors = production_security_errors(env)
        assert len(errors) == 1
        assert "must be an https:// origin" in errors[0]

    @pytest.mark.parametrize("hosts", [None, "*", "api.example.com,*", ""])
    def test_wildcard_allowed_hosts_is_rejected(self, hosts):
        errors = production_security_errors(secure_env(ALLOWED_HOSTS=hosts))
        assert len(errors) == 1
        assert "ALLOWED_HOSTS" in errors[0]

    def test_plain_http_base_url_is_rejected(self):
        errors = production_security_errors(secure_env(WEB_URL="http://app.example.com"))
        assert errors == ["WEB_URL must use https://."]


@pytest.mark.unit
class TestIsEnabled:
    @pytest.mark.parametrize("value", ["1", "true", "TRUE", " yes ", "on"])
    def test_truthy(self, value):
        assert is_enabled({"FLAG": value}, "FLAG")

    @pytest.mark.parametrize("value", ["", "0", "false", "no"])
    def test_falsy(self, value):
        assert not is_enabled({"FLAG": value}, "FLAG")

    def test_missing(self):
        assert not is_enabled({}, "FLAG")
