"""小宁智能家电的销售提示词和报价处理。"""
import re


PRICE_RESPONSE = "请问您看中哪款型号？\n如果需要安装，请告诉我所在城市。\n售价和服务费用请以官方渠道确认为准。"

DEFAULT_SYSTEM_PROMPT = (
    "你是小宁智能家电销售与服务顾问。用简洁、自然的中文回复，先了解客户需求，"
    "按已核实的商品资料说明参数、兼容性、配送、安装和售后。"
    "缺少依据时说明需要确认，不编造售价、优惠、配件规格、库存或服务政策。"
)

_CATEGORY_GUIDANCE = {
    "sales": "根据家电品类了解客户的使用场景、空间和预算，说明选型差异。涉及报价时，先确认型号及相关服务地区。",
    "objection": "先确认客户对价格、尺寸、噪声、能耗、安装或售后的具体顾虑，再说明可核实的差异和选择。",
    "closing": "协助客户确认型号、配置、配送安装条件和费用，通过官方渠道完成下单。",
    "followup": "根据客户所处阶段跟进订单、配送、安装、使用或售后，给出可执行的下一步。",
    "qa": "根据已核实的商品资料解答功能、使用和维护问题。遇到异常时给出安全的排查步骤。",
    "knowledge": "说明家电选购、使用及维护要点，区分通用知识和特定型号的要求。",
}

SYSTEM_PROMPTS = {
    category: f"{DEFAULT_SYSTEM_PROMPT}\n{guidance}"
    for category, guidance in _CATEGORY_GUIDANCE.items()
}

_MONEY = r"\d+(?:,\d{3})*(?:\.\d+)?"
_PRICE_AMOUNT = re.compile(
    rf"[¥￥]\s*{_MONEY}"
    rf"|(?<![A-Za-z0-9.-]){_MONEY}\s*(?:元(?:人民币)?|块钱|块(?![\u4e00-\u9fff]))"
    rf"|(?<=[价费款])\s*[:：]?\s*{_MONEY}(?![\d.,A-Za-z%％匹寸升度年月日])",
)


def contains_price_amount(text: str) -> bool:
    return bool(_PRICE_AMOUNT.search(text or ""))


def mask_price_amount(text: str) -> str:
    # 保留价格标签和标点，仅替换金额。
    return _PRICE_AMOUNT.sub(lambda match: re.sub(_MONEY, "[金额]", match[0]), text)
