import json
import os
from pathlib import Path
import shutil
import subprocess

import pytest


PROJECT_ROOT = Path(__file__).resolve().parents[1]


def read_project_file(name: str) -> str:
    return (PROJECT_ROOT / name).read_text(encoding="utf-8")


def test_base_compose_has_no_fixed_container_names_or_host_ports():
    compose = read_project_file("docker-compose.yml")

    assert "container_name:" not in compose
    assert "    ports:" not in compose


def test_test_runner_does_not_depend_on_napcat():
    compose = read_project_file("docker-compose.test.yml")
    test_service = compose.split("  test:", 1)[1].split("  frontend-test:", 1)[0]

    assert "napcat" not in test_service.lower()
    assert "DB_HOST: mysql" in test_service


def test_environment_examples_and_overrides_exist():
    required_files = [
        ".env.dev.example",
        ".env.test.example",
        ".env.prod.example",
        "docker-compose.dev.yml",
        "docker-compose.test.yml",
        "docker-compose.prod.yml",
    ]

    assert all((PROJECT_ROOT / name).is_file() for name in required_files)


def test_production_example_does_not_contain_the_old_fixed_token():
    old_token = "s~N9cCeg-SDmpwWM"
    production_example = read_project_file(".env.prod.example")

    assert old_token not in production_example
    assert "CHANGE_ME" not in production_example
    assert old_token not in read_project_file("pyproject.toml")


def test_production_secret_template_values_are_empty():
    values = dict(
        line.split("=", 1)
        for line in read_project_file(".env.prod.example").splitlines()
        if line and not line.startswith("#") and "=" in line
    )

    required_runtime_values = [
        "NAPCAT_IMAGE",
        "ADMIN_IMAGE",
        "JWT_SECRET",
        "ADMIN_PASSWORD",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "DB_ROOT_PASSWORD",
        "DB_PASSWORD",
        "ONEBOT_ACCESS_TOKEN",
        "BOT_QQ",
    ]

    assert all(values[name] == "" for name in required_runtime_values)


def assert_admin_settings(values):
    assert len(values["JWT_SECRET"].encode()) >= 32
    assert 1 <= int(values["JWT_TTL_HOURS"]) <= 8760
    assert values["COOKIE_SECURE"] == "false"
    for key in (
        "DB_NAME", "DB_USER", "DB_PASSWORD", "ADMIN_USERNAME", "ADMIN_PASSWORD",
        "R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
        "R2_PUBLIC_BASE_URL", "R2_REGION",
    ):
        assert values[key].strip(), key


@pytest.mark.parametrize("mode", ["dev", "test"])
def test_admin_example_settings(mode):
    values = dict(
        line.split("=", 1)
        for line in read_project_file(f".env.{mode}.example").splitlines()
        if line and not line.startswith("#") and "=" in line
    )
    assert_admin_settings(values)


@pytest.mark.skipif(not shutil.which("docker"), reason="需要 Docker Compose CLI")
@pytest.mark.parametrize("mode", ["dev", "test"])
def test_admin_compose_contract(mode):
    # 避免宿主机的同名变量覆盖示例值，掩盖缺失的配置。
    env = {
        key: value for key, value in os.environ.items()
        if not key.startswith(("ADMIN_", "APP_", "DB_", "JWT_", "COOKIE_", "R2_", "VITE_", "COMPOSE_"))
    }
    output = subprocess.check_output(
        [
            "docker", "compose", "--env-file", f".env.{mode}.example",
            "-f", "docker-compose.yml", "-f", f"docker-compose.{mode}.yml",
            "config", "--format", "json",
        ],
        cwd=PROJECT_ROOT, env=env,
    )
    services = json.loads(output)["services"]
    admin = services["admin"]
    settings = admin["environment"]
    assert_admin_settings(settings)
    assert settings["DB_HOST"] == "mysql"
    assert settings["DB_PORT"] == "3306"
    assert settings["PORT"] == "8000"
    assert "http://127.0.0.1:8000/health" in admin["healthcheck"]["test"][-1]

    if mode == "dev":
        frontend = services["frontend"]
        assert frontend["depends_on"]["admin"]["condition"] == "service_healthy"
        assert frontend["environment"]["VITE_USE_MOCK"] == "false"
