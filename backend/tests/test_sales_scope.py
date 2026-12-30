import unittest

from pydantic import ValidationError
from sqlalchemy import create_engine, literal, select

from app.categories import active_category
from app.main import app
from app.models.chat import DataCategory
from app.models.database import Base
from app.routers.export import ExportConfig, get_supported_formats
from app.routers.quiz import GenerateQuizRequest
from app.services.data_generator import SCENARIO_TEMPLATES, SYSTEM_PROMPTS
from app.services.training_data import ConversationTurn, QualityEvaluator


class SalesScopeTests(unittest.TestCase):
    def test_student_management_removed(self):
        self.assertFalse(any("student" in path for path in app.openapi()["paths"]))
        self.assertFalse(any("student" in table for table in Base.metadata.tables))

    def test_retired_category_unavailable(self):
        self.assertNotIn("course", {category.value for category in DataCategory})
        self.assertNotIn("course", SYSTEM_PROMPTS)
        self.assertNotIn("course", {s["category"] for s in SCENARIO_TEMPLATES})
        self.assertNotIn("course", {c["id"] for c in get_supported_formats()["categories"]})
        with self.assertRaises(ValidationError):
            GenerateQuizRequest(category="course")
        with self.assertRaises(ValidationError):
            ExportConfig(categories=["course"])

    def test_sales_categories_still_work(self):
        evaluator = QualityEvaluator()
        for text, expected in [("课程太贵", "objection"), ("付款", "closing"),
                               ("回访", "followup"), ("价格", "sales"), ("课程是什么？", "qa")]:
            with self.subTest(text=text):
                self.assertEqual(evaluator.categorize([ConversationTurn("user", text)]), expected)

    def test_export_respects_manual_reclassification(self):
        with create_engine("sqlite://").connect() as conn:
            for human, auto, expected in [(None, "course", False), ("course", "sales", False),
                                          ("sales", "course", True), (None, None, True)]:
                self.assertEqual(conn.scalar(select(active_category(literal(human), literal(auto)))), expected)

