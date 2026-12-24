"""Application liveness endpoint registration."""

from loguru import logger


async def health() -> dict[str, str]:
    """Return a lightweight liveness response without touching external services."""
    return {"status": "ok"}


async def invalidate_cache() -> dict[str, str]:
    """Best-effort internal hook to clear the voice actor/alias name cache."""
    from bot.plugins.voice_actor.services import invalidate_known_names

    invalidate_known_names()
    logger.info("收到内部通知，已清空别名词表缓存")
    return {"status": "ok"}


def register_health_route(driver) -> bool:
    """Register the liveness and internal cache invalidation endpoints."""
    app = getattr(driver, "server_app", None)
    if app is None:
        logger.warning("未找到 FastAPI server_app，健康检查路由未挂载")
        return False

    if getattr(app.state, "health_route_registered", False):
        return True

    app.add_api_route("/health", health, methods=["GET"], tags=["health"])
    app.add_api_route(
        "/internal/cache/invalidate",
        invalidate_cache,
        methods=["POST"],
        tags=["internal"],
    )
    app.state.health_route_registered = True
    logger.info("健康检查路由挂载完成: /health, /internal/cache/invalidate")
    return True
