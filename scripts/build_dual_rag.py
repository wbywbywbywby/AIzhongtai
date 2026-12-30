# -*- coding: utf-8 -*-
"""
方案 C：两库分离脚本

从 rag_cleaned.csv 生成：
1. rag_knowledge_base.csv  - 标准知识库（结构化 Q&A，50-80条）
2. rag_script_library.csv  - 话术参考库（保留口语风格，~350条）

用法:
    python scripts/build_dual_rag.py rag_cleaned.csv
"""
import csv
import re
import json
import sys
from collections import defaultdict
from typing import List, Dict, Tuple


# ==================== 知识库：核心问题 + 标准答案 ====================

# 按 intent 定义核心问题和标准答案
# 每个核心问题包含：canonical_question, variants, standard_answer, intent, tags
KNOWLEDGE_BASE = [{'question': '小宁冰箱放进橱柜前要量哪里？',
  'variants': ['嵌入式冰箱怎么量尺寸', '冰箱旁边要给门留空间吗'],
  'answer': '先测预留位置的宽、高和深度，并检查柜门、墙面是否挡住冰箱开门。散热距离和开门所需空间请查对应型号的安装说明。',
  'intent': '选购咨询',
  'tags': ['冰箱', '尺寸', '散热'],
  'source': '小宁智能家电通用咨询示例'},
 {'question': '小宁空调多少钱？安装另外收费吗？',
  'variants': ['小宁空调怎么报价', '空调安装费用怎么算'],
  'answer': '先确认空调型号和安装城市。售价及基础安装、加长管线或高空作业等费用，请以对应订单页面和服务确认结果为准。',
  'intent': '价格咨询',
  'tags': ['空调', '价格', '安装'],
  'source': '小宁智能家电通用咨询示例'},
 {'question': '小宁智能门锁能装在原来的门上吗？',
  'variants': ['旧防盗门能装小宁门锁吗', '换智能门锁要确认什么'],
  'answer': '安装前需要确认门的材质、厚度、开门方向和原锁体规格，再和目标型号的安装要求核对。门体是否需要改孔可由安装人员确认。',
  'intent': '安装咨询',
  'tags': ['门锁', '锁体', '安装'],
  'source': '小宁智能家电通用咨询示例'},
 {'question': '小宁音箱换了路由器以后连不上 WiFi，怎么办？',
  'variants': ['小宁音箱换网后怎么重新配网', '小宁音箱离线怎么处理'],
  'answer': '先确认新网络可用，再根据对应型号的配网说明，检查支持的无线频段和绑定步骤。仍然失败时，记录提示信息和型号并联系售后。',
  'intent': '使用排查',
  'tags': ['音箱', 'WiFi', '配网'],
  'source': '小宁智能家电通用咨询示例'},
 {'question': '小宁冰箱出现故障，报修需要准备什么？',
  'variants': ['小宁冰箱怎么申请售后', '家电报修要哪些信息'],
  'answer': '建议准备订单信息、设备型号和故障现象。保修范围、上门安排和可能产生的费用，由官方售后根据商品和订单核实。',
  'intent': '售后咨询',
  'tags': ['冰箱', '报修', '售后'],
  'source': '小宁智能家电通用咨询示例'},
 {'question': '下单小宁家电之前要确认什么？',
  'variants': ['小宁家电下单前怎么确认', '买家电前要核对配送和安装吗'],
  'answer': '下单前核对型号、配置、收货地址、送货入户条件、安装要求和费用。确认后在官方渠道下单，并保留订单和服务记录。',
  'intent': '成交转化',
  'tags': ['下单', '配送', '安装'],
  'source': '小宁智能家电通用咨询示例'}]


def build_knowledge_csv(output_path: str):
    """
    生成知识库 CSV（方案 C 格式：一条知识一行 + 结构化元数据列）

    列：question, answer, intent, tags, source, variants
    - question: 标准问题
    - answer: 自然语言回答（RAG 向量检索友好）
    - intent: 意图分类（用于下游精确过滤）
    - tags: 关键词标签，逗号分隔（用于元数据过滤）
    - source: 数据来源
    - variants: 问题变体，竖线分隔（提升搜索召回率）
    """
    fieldnames = ['question', 'answer', 'intent', 'tags', 'source', 'variants']
    with open(output_path, 'w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction='ignore')
        writer.writeheader()
        for item in KNOWLEDGE_BASE:
            writer.writerow({
                'question': item['question'],
                'answer': item['answer'].strip(),
                'intent': item['intent'],
                'tags': ','.join(item['tags']),
                'source': item['source'],
                'variants': '|'.join(item.get('variants', [])),
            })
    print(f"知识库（方案C）: {len(KNOWLEDGE_BASE)} 条 → {output_path}")


def build_knowledge_volcano_csv(output_path: str):
    """
    生成火山引擎兼容格式：展开 variants 为多行 question,answer

    每个 variant 独立一行，answer 重复。
    适用于火山引擎知识库等只支持 question,answer 两列的平台。
    """
    rows_written = 0
    with open(output_path, 'w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=['question', 'answer'])
        writer.writeheader()
        for item in KNOWLEDGE_BASE:
            answer = item['answer'].strip()
            # 主问题
            writer.writerow({'question': item['question'], 'answer': answer})
            rows_written += 1
            # 变体展开
            for v in item.get('variants', []):
                writer.writerow({'question': v, 'answer': answer})
                rows_written += 1
    print(f"知识库（火山兼容）: {rows_written} 行（{len(KNOWLEDGE_BASE)} 条展开） → {output_path}")


def build_script_library(input_path: str, output_path: str):
    """从清洗后数据生成话术参考库"""
    with open(input_path, 'r', encoding='utf-8-sig') as f:
        rows = list(csv.DictReader(f))

    print(f"话术库输入: {len(rows)} 条")

    # 过滤条件
    COURSE_INTRO_SHORT = "加密视频+直播答疑+班级群"
    filtered = []
    removed = {'short': 0, 'dup_intro': 0, 'low_info': 0}

    for row in rows:
        answer = row.get('answer', '')

        # 1. 删除精简版课程介绍（67条重复垃圾）
        if answer.strip() == f"{COURSE_INTRO_SHORT}\n按我规划的顺序学 不懂群里问\n学差不多了约我模拟面试":
            removed['dup_intro'] += 1
            continue

        # 2. 删除 answer < 50 字（信息量太低）
        if len(answer.strip()) < 50:
            removed['short'] += 1
            continue

        # 3. 删除纯追问/反问式answer
        q_marks = answer.count('?') + answer.count('？')
        if q_marks >= 3 and len(answer) < 80:
            removed['low_info'] += 1
            continue

        filtered.append(row)

    print(f"  删除精简版重复: {removed['dup_intro']}")
    print(f"  删除过短(<50字): {removed['short']}")
    print(f"  删除低信息量: {removed['low_info']}")
    print(f"话术库输出: {len(filtered)} 条 → {output_path}")

    # 写出
    fieldnames = ['question', 'answer', 'category', 'intent', 'tags', 'source', 'confidence', 'content_type']
    with open(output_path, 'w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction='ignore')
        writer.writeheader()
        writer.writerows(filtered)


def main():
    import argparse
    import os
    parser = argparse.ArgumentParser(description='方案C：两库分离（含火山引擎兼容格式）')
    parser.add_argument('input', help='清洗后 CSV 文件路径')
    parser.add_argument('--knowledge', default='rag_knowledge_base.csv', help='知识库输出路径')
    parser.add_argument('--scripts', default='rag_script_library.csv', help='话术库输出路径')
    parser.add_argument('--volcano', action='store_true', help='同时生成火山引擎兼容的展开格式')
    args = parser.parse_args()

    print("=" * 50)
    print("方案 C：两库分离")
    print("=" * 50)
    print()

    # 1. 生成知识库（方案 C 紧凑格式）
    build_knowledge_csv(args.knowledge)

    # 1.5 可选：同时生成火山引擎兼容格式
    if args.volcano:
        base, ext = os.path.splitext(args.knowledge)
        volcano_path = f"{base}_volcano{ext}"
        build_knowledge_volcano_csv(volcano_path)
    print()

    # 2. 生成话术库
    build_script_library(args.input, args.scripts)
    print()

    print("=" * 50)
    print("完成")
    print(f"  知识库:   {args.knowledge} ({len(KNOWLEDGE_BASE)} 条，方案C 元数据格式)")
    if args.volcano:
        print(f"  火山兼容: {volcano_path} (展开 variants 的扁平格式)")
    print(f"  话术库:   {args.scripts}")
    print("=" * 50)


if __name__ == '__main__':
    main()

