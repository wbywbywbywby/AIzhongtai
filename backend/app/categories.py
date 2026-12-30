"""对话分类兼容处理。历史记录保留，停止使用已下线的分类。"""
from typing import Annotated

from pydantic import AfterValidator
from sqlalchemy import func


RETIRED_CATEGORY = "course"


def validate_category(value: str) -> str:
    if value.strip().lower() == RETIRED_CATEGORY:
        raise ValueError("该对话分类已停用")
    return value


ConversationCategory = Annotated[str, AfterValidator(validate_category)]


def active_category(*columns):
    """按人工分类、自动分类的顺序选择，未分类数据仍可使用。"""
    return func.coalesce(*(func.nullif(column, "") for column in columns), "") != RETIRED_CATEGORY
