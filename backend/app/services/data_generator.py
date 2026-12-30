# -*- coding: utf-8 -*-
"""
LLM 驱动的训练数据批量生成服务
生成小宁智能家电选购、安装和售后场景的微信对话
"""
import json
import re
import random
import time
import threading
from typing import List, Dict, Optional, Tuple
from dataclasses import dataclass, field

from app.config import get_settings
from app.sales_prompts import DEFAULT_SYSTEM_PROMPT, PRICE_RESPONSE, SYSTEM_PROMPTS, contains_price_amount

settings = get_settings()


# ==================== 场景模板定义 ====================

def _scenario(category: str, title: str, persona: str, opening: str, *topics: str) -> Dict:
    return {
        "category": category,
        "title": title,
        "user_persona": persona,
        "user_opening": opening,
        "key_topics": list(topics),
    }


SCENARIO_TEMPLATES = [
    _scenario("sales", "卧室空调选购", "顶楼住户，卧室西晒", "卧室下午特别热，空调选多大的？",
              "房间面积", "日晒和隔热", "核对制冷量"),
    _scenario("sales", "客厅空调选型", "客厅连着餐厅的装修业主", "客餐厅打通了，挂式还是柜式合适？",
              "连通面积", "送风范围", "安装位置"),
    _scenario("sales", "小厨房选冰箱", "厨房准备打柜子的客户", "想装小宁冰箱，柜子要留多宽？",
              "机身尺寸", "散热间隙", "开门空间"),
    _scenario("sales", "家庭囤菜需求", "每周集中采购的四口之家", "我们爱囤冻肉，怎么选冰箱？",
              "冷冻室容积", "分区需求", "摆放空间"),
    _scenario("sales", "老人用智能门锁", "为父母换锁的客户", "父母不习惯用手机，门锁怎么选？",
              "开锁习惯", "备用方式", "门体适配"),
    _scenario("sales", "换锁前检查", "老房子准备更换门锁的业主", "老防盗门能装小宁门锁吗？",
              "门厚", "开门方向", "专业安装评估"),
    _scenario("sales", "音箱联动空调", "想在客厅用语音控制空调的用户", "小宁音箱能控制我家的旧空调吗？",
              "设备型号", "兼容列表", "联网条件"),
    _scenario("sales", "卧室使用音箱", "想睡前听歌的租客", "我想在卧室放个音箱，选哪种？",
              "使用习惯", "空间大小", "按型号核实定时功能"),
    _scenario("sales", "新房家电搭配", "准备分批添置家电的新住户", "装修快结束了，冰箱和空调先买哪个？",
              "入住时间", "预留空间", "送装顺序"),
    _scenario("sales", "空调安装费用", "正在比价的高层住户", "小宁空调多少钱？楼层高会加钱吗？",
              "型号和城市", "安装条件", "核对收费项目"),
    _scenario("objection", "预算有限", "担心超出预算的客户", "这款冰箱有点贵，有便宜点的吗？",
              "预算范围", "必要功能", "同规格比较"),
    _scenario("objection", "担心夜间噪声", "睡眠浅的客户", "卧室空调晚上开着会不会吵？",
              "使用模式", "核对噪声参数", "安装位置"),
    _scenario("objection", "担心电费", "经常在家办公的客户", "空调每天开很久，电费会不会特别高？",
              "使用时长", "能效标识", "实际用电的影响因素"),
    _scenario("objection", "担心冰箱送不进门", "家里过道比较窄的客户", "就怕买了冰箱卡在楼梯转角",
              "包装尺寸", "转角宽度", "配送前核对"),
    _scenario("objection", "担心门锁没电", "经常出差的用户", "万一智能门锁没电了，我怎么回家？",
              "低电量提醒", "按说明书核对备用开锁方式", "联系官方售后"),
    _scenario("objection", "担心音箱隐私", "重视隐私的家长", "音箱能关麦克风吗？家里有孩子",
              "确认型号", "麦克风控制", "隐私设置"),
    _scenario("objection", "怕家电操作复杂", "给父母买空调的客户", "不装手机软件也能操作吗？",
              "日常需求", "核对遥控器功能", "区分联网功能"),
    _scenario("objection", "担心售后范围", "准备搬到外地的用户", "搬家后还能在当地保修吗？",
              "购买渠道", "当地服务范围", "保修凭证"),
    _scenario("closing", "空调下单核对", "已经选好空调的客户", "这款就行，下单要选哪一项？",
              "核对型号", "送装选项", "确认订单总额"),
    _scenario("closing", "冰箱配送安排", "周末才在家的客户", "准备买冰箱了，能选周末送货吗？",
              "配送区域", "查看可选时段", "下单备注"),
    _scenario("closing", "智能门锁安装预约", "想尽快装锁的客户", "门锁买好后怎么约师傅？",
              "确认适配", "订单服务入口", "核实预约结果"),
    _scenario("closing", "核对活动优惠", "结算时看不到优惠的客户", "我到付款那一步了，怎么没看到优惠？",
              "核实活动条件", "核对所选规格", "确认结算页"),
    _scenario("closing", "确认音箱版本", "购物车里有两款音箱的客户", "我想选能跟家里设备联动的那款，怎么确认？",
              "比对型号", "核对兼容性", "确认下单规格"),
    _scenario("followup", "音箱配网失败", "换路由器后设备离线的用户", "小宁音箱连不上新 WiFi，怎么办？",
              "查看设备状态", "确认网络兼容性", "保护密码"),
    _scenario("followup", "空调不制冷", "第一次使用空调的用户", "空调吹了半天还是热风",
              "核对模式和设定温度", "检查出风口遮挡", "持续异常联系售后"),
    _scenario("followup", "冰箱异响", "刚搬家的用户", "冰箱搬完家之后时不时嗡嗡响",
              "出现时机", "摆放是否平稳", "异常持续时联系售后"),
    _scenario("followup", "更改送货时间", "临时要出差的用户", "明天收不了冰箱，怎么改时间？",
              "核实订单状态", "配送联系渠道", "等待改约确认"),
    _scenario("followup", "售后退换咨询", "收到音箱后发现外壳破损的用户", "音箱到货就有裂痕，能换吗？",
              "暂停使用", "保留包装和照片", "通过原购买渠道申请售后"),
    _scenario("followup", "门锁电量提醒", "收到低电量提醒的用户", "门锁提示电量低了，我该怎么处理？",
              "核对供电方式", "查阅型号说明书", "确认备用开锁方式"),
    _scenario("qa", "冰箱分区温度", "第一次使用新冰箱的家庭", "冷藏和冷冻温度怎么调？",
              "确认型号", "查看说明书", "食品储存要求"),
    _scenario("knowledge", "看懂空调能效标识", "想比较两台空调的客户", "能效等级和制冷量有什么区别？",
              "能效含义", "制冷能力", "同条件比较"),
]


def _example(*turns: Tuple[str, str]) -> List[Dict[str, str]]:
    messages = []
    for question, answer in turns:
        messages.append({"role": "user", "content": question})
        messages.append({"role": "assistant", "content": answer})
    return messages


BUILTIN_FEW_SHOT_EXAMPLES = {
    "sales": [
        _example(
            ("小宁冰箱想放在柜子里，怎么量？", "先量预留位置的宽、高、深。旁边有墙吗？"),
            ("右侧贴墙，左侧是柜子。", "那还得考虑开门空间。您看中哪款冰箱了？"),
            ("还没挑，想先把柜子定下来。", "建议先选好型号，再按安装图留出散热和开门空间，免得抽屉拉不出来。"),
        ),
    ],
    "objection": [
        _example(
            ("小宁空调多少钱？有优惠吗？", PRICE_RESPONSE),
            ("还没挑型号，想装在杭州的卧室。", "卧室多大？下午晒太阳吗？"),
            ("大概十五平，朝西。", "西晒会增加制冷需求。可以先按房间情况筛选，再看同一型号的到手价。"),
        ),
    ],
    "closing": [
        _example(
            ("小宁冰箱就要这台了。下单前还要看什么？", "先核对型号和颜色。家里最窄的入口量过了吗？"),
            ("厨房门量过了，电梯没量。", "建议再量一下电梯门和转角，和商品页上的包装尺寸对照。"),
            ("可以选送货时间吗？", "在结算页选好收货地区，看看有哪些配送时段可选。"),
        ),
    ],
    "followup": [
        _example(
            ("小宁音箱突然离线了。", "最近换过路由器或改过无线网络密码吗？"),
            ("昨天换了路由器。要把密码发给你吗？", "密码自己保管就好。先确认手机能连上新网络。"),
            ("手机可以上网。", "再按这款音箱的说明书重新配网。如果还有报错，告诉我提示内容就行。"),
        ),
    ],
    "qa": [
        _example(
            ("小宁门锁能用普通电池吗？", "要看门锁的供电方式。您知道具体型号吗？"),
            ("我只知道是家里的智能锁。", "可以先在订单详情里找型号。"),
            ("找到后怎么看？", "对照说明书的电源规格，确认电池类型和更换方法。"),
        ),
    ],
    "knowledge": [
        _example(
            ("冰箱标的总容积就是冷冻室大小吗？", "总容积还包括冷藏等其他分区。您平常主要存什么？"),
            ("喜欢囤饺子和冻肉。", "那可以重点看冷冻室的容积和抽屉尺寸。"),
            ("两台总容积一样，冷冻室也会不同吗？", "会的，各分区的比例可能不同，可以对照参数表看。"),
        ),
    ],
    "casual": [
        _example(
            ("在吗？", "在的，您想了解哪款家电？"),
            ("刚才路过小宁门店，没顾上进去。", "您当时看到什么感兴趣的产品了？"),
            ("一款小音箱，回去再看。", "好，有照片或型号就能帮您一起看。"),
        ),
    ],
}


def validate_conversation_style(conversation: List[Dict[str, str]]) -> Tuple[bool, List[str]]:
    """检查生成对话结构及无报价依据时的客服回复。"""
    issues = []
    if not conversation or len(conversation) < 6:
        return False, ["对话太短，至少需要6条消息（3轮）"]

    if conversation[0].get("role") != "user":
        issues.append("对话必须以user开头")
    if conversation[-1].get("role") != "assistant":
        issues.append("对话必须以客服回复结束")

    for i, msg in enumerate(conversation):
        if msg.get("role") != "assistant":
            continue
        if i and conversation[i - 1].get("role") == "assistant":
            issues.append(f"第{i}条: 连续的assistant消息")
        content = msg.get("content", "").strip()
        if not content:
            issues.append(f"第{i}条assistant: 内容为空")
        elif contains_price_amount(content) or re.search(r"\d+(?:\.\d+)?\s*折(?!叠)", content):
            issues.append(f"第{i}条客服回复包含未经核实的报价或折扣")

    return not issues, issues


# ==================== 真实数据加载 ====================

def load_real_examples(jsonl_path: str = None) -> List[List[Dict[str, str]]]:
    """
    从 JSONL 文件加载真实对话示例 (去掉system消息)
    """
    import os
    if jsonl_path is None:
        # 尝试找到项目根目录的JSONL文件
        base_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
        candidates = [
            os.path.join(base_dir, "labeled_training_jsonl_92examples (5).jsonl"),
            os.path.join(base_dir, "labeled_training_jsonl_92examples.jsonl"),
        ]
        for c in candidates:
            if os.path.exists(c):
                jsonl_path = c
                break

    if not jsonl_path or not os.path.exists(jsonl_path):
        return []

    examples = []
    with open(jsonl_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                data = json.loads(line)
                messages = data.get("messages", [])
                # 去掉system消息 只保留user/assistant
                conv = [
                    {"role": m["role"], "content": m["content"]}
                    for m in messages
                    if m["role"] in ("user", "assistant")
                ]
                # 历史导出的其他业务对话不能作为家电客服的示范。
                if len(conv) >= 4 and any("小宁" in msg["content"] for msg in messages):
                    if any(contains_price_amount(msg["content"]) for msg in conv if msg["role"] == "assistant"):
                        continue
                    examples.append(conv)
            except (json.JSONDecodeError, KeyError):
                continue

    return examples


# ==================== 数据生成器 ====================

@dataclass
class GenerationProgress:
    """生成进度"""
    total: int = 0
    completed: int = 0
    passed: int = 0
    failed: int = 0
    errors: List[str] = field(default_factory=list)
    is_running: bool = False
    results: List[Dict] = field(default_factory=list)


class DataGenerator:
    """
    LLM 驱动的训练数据生成器
    严格复刻真实微信对话风格
    """

    def __init__(self):
        self.client = None
        self.model = None
        self._init_client()
        self.real_examples = load_real_examples()
        self.progress = GenerationProgress()

    def _init_client(self):
        """初始化 LLM 客户端"""
        try:
            from openai import OpenAI
            if settings.deepseek_api_key:
                self.client = OpenAI(
                    api_key=settings.deepseek_api_key,
                    base_url=settings.deepseek_base_url
                )
                self.model = "deepseek-chat"
            elif settings.openai_api_key:
                self.client = OpenAI(
                    api_key=settings.openai_api_key,
                    base_url=settings.openai_base_url
                )
                self.model = "gpt-4o-mini"
        except Exception as e:
            print(f"[DataGenerator] LLM client init failed: {e}")

    def _get_few_shot_examples(self, category: str, count: int = 5) -> List[List[Dict]]:
        """
        从真实数据中随机抽取 few-shot 示例
        """
        if self.real_examples:
            available = list(self.real_examples)
            random.shuffle(available)
            return available[:count]

        fallback_examples = BUILTIN_FEW_SHOT_EXAMPLES.get(category) or BUILTIN_FEW_SHOT_EXAMPLES["sales"]
        available = list(fallback_examples)
        random.shuffle(available)
        return available[:count]

    def _format_example_for_prompt(self, example: List[Dict]) -> str:
        """
        将一条真实对话格式化为 prompt 中的示例
        """
        lines = []
        for msg in example:
            role_label = "用户" if msg["role"] == "user" else "小宁客服"
            lines.append(f"[{role_label}]: {msg['content']}")
        return "\n".join(lines)

    def _build_prompt(self, scenario: Dict) -> str:
        """
        构造生成 prompt
        核心策略: 5 条 few-shot 真实对话 + 场景描述 + 角色设定(system prompt)
        """
        # 获取 few-shot 示例
        examples = self._get_few_shot_examples(scenario["category"], count=5)

        # 构建示例文本
        example_texts = []
        for i, ex in enumerate(examples):
            example_texts.append(f"=== 参考对话 {i + 1} ===\n{self._format_example_for_prompt(ex)}")

        examples_block = "\n\n".join(example_texts)

        # 获取对应分类的system prompt角色设定
        system_prompt = SYSTEM_PROMPTS.get(scenario["category"], DEFAULT_SYSTEM_PROMPT)

        return f"""请生成一段小宁智能家电顾客与客服的微信对话，用于销售和售后训练。

=== 客服职责 ===
{system_prompt}

=== 参考对话 ===
{examples_block}

=== 本次场景 ===
场景：{scenario['title']}
顾客背景：{scenario['user_persona']}
开场白：{scenario['user_opening']}
需要讨论：{'、'.join(scenario['key_topics'])}

生成要求：
1. 以顾客开场，客服收尾。双方交替发言，共4至8轮，每轮包含一问一答。
2. 每次回复用一两句自然的短句，结合上文给出下一步建议。已经确认的信息无需重复询问。
3. 示例仅供参考语气和对话节奏。围绕本次场景编写新的对话，勿照抄示例或把示例中的信息当作商品资料。
4. 缺少商品资料时，先确认必要信息，再说明去哪里核实。禁止编造型号参数、价格、优惠、安装费、库存、售后政策或办理结果。
5. 遇到冒烟、漏电等危险情况，优先提醒停止使用并联系专业人员，禁止指导顾客自行拆机。
6. 不要生成真实电话号码、详细住址、密码或验证码。

仅输出 JSON 数组，按如下格式连续写完所有轮次，消息内换行用 \\n 转义：
[
  {{"role": "user", "content": "顾客的问题"}},
  {{"role": "assistant", "content": "小宁客服的回复"}}
]"""

    def _parse_response(self, response_text: str) -> Optional[List[Dict[str, str]]]:
        """
        解析 LLM 返回的对话 JSON
        """
        text = response_text.strip()

        # 尝试提取 JSON 数组
        if "```json" in text:
            text = text.split("```json")[1].split("```")[0]
        elif "```" in text:
            text = text.split("```")[1].split("```")[0]

        # 找到第一个 [ 和最后一个 ]
        start = text.find("[")
        end = text.rfind("]")
        if start == -1 or end == -1:
            return None

        json_str = text[start:end + 1]

        try:
            conversation = json.loads(json_str)
            if not isinstance(conversation, list):
                return None

            # 标准化格式
            result = []
            for msg in conversation:
                if not isinstance(msg, dict):
                    continue
                role = msg.get("role", "")
                content = msg.get("content", "")
                if role in ("user", "assistant") and content.strip():
                    result.append({"role": role, "content": content.strip()})

            return result if len(result) >= 6 else None

        except json.JSONDecodeError:
            return None

    def _generate_one(self, scenario: Dict, max_retries: int = 3) -> Tuple[Optional[Dict], Optional[str]]:
        """
        生成一条对话, 失败重试
        返回格式: {"conversation_json": [...], "category": ..., "title": ..., ...}
        """
        if not self.client:
            return None, "LLM 客户端未初始化"

        last_error: Optional[str] = None

        for attempt in range(max_retries):
            try:
                prompt = self._build_prompt(scenario)

                response = self.client.chat.completions.create(
                    model=self.model,
                    messages=[
                        {"role": "user", "content": prompt}
                    ],
                    temperature=0.9,
                    max_tokens=2000,
                )

                result_text = response.choices[0].message.content
                conversation = self._parse_response(result_text)

                if conversation is None:
                    last_error = "LLM 返回结果不是有效对话 JSON"
                    continue

                # 风格校验
                passed, issues = validate_conversation_style(conversation)
                if not passed:
                    last_error = f"风格校验未通过: {'; '.join(issues[:3])}"
                    print(f"[DataGenerator] 校验失败 (尝试{attempt + 1}): {issues[:3]}")
                    continue

                # 通过校验
                return {
                    "conversation_json": conversation,
                    "category": scenario["category"],
                    "quality": "high",
                    "title": scenario["title"],
                    "description": f"LLM生成 - {scenario['user_persona']}",
                    "tags": scenario["key_topics"],
                    "source": "llm_generated",
                    "created_by": "auto_generator",
                }, None

            except Exception as e:
                last_error = f"调用模型失败: {str(e)}"
                print(f"[DataGenerator] 生成异常 (尝试{attempt + 1}): {e}")
                time.sleep(1)

        return None, last_error or "生成失败 未拿到有效结果"

    def generate_batch(
        self,
        target_count: int = 200,
        categories: Optional[List[str]] = None,
    ) -> GenerationProgress:
        """
        批量生成对话数据

        Args:
            target_count: 目标生成数量
            categories: 指定分类, None 表示全部

        Returns:
            GenerationProgress 进度对象
        """
        if not self.client:
            self.progress = GenerationProgress()
            self.progress.errors.append("LLM 客户端未初始化 请检查 API Key 配置")
            return self.progress

        # 筛选场景
        templates = SCENARIO_TEMPLATES
        if categories:
            templates = [t for t in templates if t["category"] in categories]

        if not templates:
            self.progress = GenerationProgress()
            self.progress.errors.append("没有匹配的场景模板")
            return self.progress

        # 计算每个场景需要生成多少条
        per_scenario = max(1, target_count // len(templates))
        remainder = target_count - per_scenario * len(templates)

        # 构建生成任务列表
        tasks = []
        for template in templates:
            count = per_scenario
            if remainder > 0:
                count += 1
                remainder -= 1
            for _ in range(count):
                tasks.append(template)

        random.shuffle(tasks)

        # 初始化进度
        self.progress = GenerationProgress(
            total=len(tasks),
            is_running=True,
        )

        # 逐条生成
        for i, scenario in enumerate(tasks):
            if not self.progress.is_running:
                break

            result, error = self._generate_one(scenario)
            self.progress.completed = i + 1

            if result:
                self.progress.passed += 1
                self.progress.results.append(result)
            else:
                self.progress.failed += 1
                if error and len(self.progress.errors) < 50:
                    self.progress.errors.append(f"{scenario['title']}: {error}")

            # 控制速率 避免 API 限流
            if i > 0 and i % 10 == 0:
                time.sleep(0.5)

        self.progress.is_running = False
        return self.progress

    def generate_batch_async(
        self,
        target_count: int = 200,
        categories: Optional[List[str]] = None,
    ) -> GenerationProgress:
        """
        异步批量生成 (后台线程)
        """
        self.progress = GenerationProgress(is_running=True)

        def _run():
            self.generate_batch(target_count, categories)

        thread = threading.Thread(target=_run, daemon=True)
        thread.start()

        return self.progress

    def get_progress(self) -> Dict:
        """获取当前生成进度"""
        return {
            "total": self.progress.total,
            "completed": self.progress.completed,
            "passed": self.progress.passed,
            "failed": self.progress.failed,
            "is_running": self.progress.is_running,
            "error_count": len(self.progress.errors),
            "errors": self.progress.errors[:10],  # 最多返回10条错误
        }


# 单例
_generator_instance = None


def get_generator() -> DataGenerator:
    """获取生成器单例"""
    global _generator_instance
    if _generator_instance is None:
        _generator_instance = DataGenerator()
    return _generator_instance
