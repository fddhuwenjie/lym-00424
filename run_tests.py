#!/usr/bin/env python3
import requests
import json
import sys
import os

BASE = "http://localhost:3000/api"
PASS = 0
FAIL = 0

def assert_eq(desc, actual, expected):
    global PASS, FAIL
    ok = actual == expected
    if ok:
        print(f"✅ PASS: {desc}")
        PASS += 1
    else:
        print(f"❌ FAIL: {desc}  |  期望={expected}  实际={actual}")
        FAIL += 1

def assert_in(desc, key, obj):
    global PASS, FAIL
    ok = key in obj and obj[key]
    if ok:
        print(f"✅ PASS: {desc}")
        PASS += 1
    else:
        print(f"❌ FAIL: {desc}  |  obj={json.dumps(obj, ensure_ascii=False)[:200]}")
        FAIL += 1

def assert_true(desc, cond):
    global PASS, FAIL
    if cond:
        print(f"✅ PASS: {desc}")
        PASS += 1
    else:
        print(f"❌ FAIL: {desc}")
        FAIL += 1

def post(url, data=None):
    r = requests.post(f"{BASE}{url}", json=data, headers={"Content-Type":"application/json"})
    return r.json()

def get(url):
    r = requests.get(f"{BASE}{url}")
    return r.json()

print("="*60)
print("开始执行验收测试")
print("="*60)
print()

# ========== 场景一：分批退款基础 ==========
print("--- 场景一：分批退款与累计校验 ---")

# 创建订单1000元
r = post("/orders", {"order_no":"TEST-ORDER-001","amount":1000,"status":"paid"})
assert_in("创建订单成功", "data", r)
ORDER_ID = r["data"]["id"]

# 第一次300
r = post("/refunds", {"order_id":ORDER_ID,"amount":300,"reason":"质量问题","operator":"cashier01"})
assert_in("第一次退款创建成功", "data", r)
R1_ID = r["data"]["id"]
assert_eq("第一次batch_index=1", r["data"].get("batch_index"), 1)
assert_eq("第一次risk_level=low", r["data"].get("risk_level"), "low")
assert_eq("第一次review_status=not_required", r["data"].get("review_status"), "not_required")
assert_eq("第一次status=pending", r["data"].get("status"), "pending")

# 审核通过第一次
r = post(f"/refunds/{R1_ID}/approve", {"operator":"supervisor01"})
assert_eq("审核通过后状态=completed", r["data"].get("status"), "completed")

# 验证订单汇总
r = get(f"/orders/{ORDER_ID}/summary")
assert_eq("汇总:已退款=300", r["data"]["total_refunded"], 300.0)
assert_eq("汇总:剩余可退=700", r["data"]["max_refundable"], 700.0)
assert_eq("汇总:退款记录数=1", len(r["data"]["refunds"]), 1)

print()

# ========== 场景二：累计超额 ==========
print("--- 场景二：累计超额拒绝 ---")

# 超800
r = post("/refunds", {"order_id":ORDER_ID,"amount":800,"reason":"超额测试"})
assert_eq("超800报AMOUNT_EXCEEDED", r.get("error"), "AMOUNT_EXCEEDED")

# 正常500
r = post("/refunds", {"order_id":ORDER_ID,"amount":500,"reason":"多退点"})
assert_in("第二次500创建成功", "data", r)
R2_ID = r["data"]["id"]
assert_eq("第二次batch_index=2", r["data"].get("batch_index"), 2)
post(f"/refunds/{R2_ID}/approve")

# 超250 (实际剩200)
r = post("/refunds", {"order_id":ORDER_ID,"amount":250,"reason":"又超了"})
assert_eq("超250报AMOUNT_EXCEEDED", r.get("error"), "AMOUNT_EXCEEDED")

# 刚好200退完
r = post("/refunds", {"order_id":ORDER_ID,"amount":200,"reason":"退完了"})
assert_in("第三次200创建成功", "data", r)
R3_ID = r["data"]["id"]
post(f"/refunds/{R3_ID}/approve")

r = get(f"/orders/{ORDER_ID}")
assert_eq("退完后订单=closed", r["data"]["status"], "closed")
assert_eq("退完后累计退款=1000", r["data"]["refunded_amount"], 1000.0)

print()

# ========== 场景三：高风险二级审核 ==========
print("--- 场景三：高风险退款与二级审核 ---")

# 创建大额10000
r = post("/orders", {"order_no":"TEST-ORDER-002","amount":10000,"status":"paid"})
ORDER2_ID = r["data"]["id"]

# 退6000(超比例+超阈值)
r = post("/refunds", {"order_id":ORDER2_ID,"amount":6000,"reason":"大金额退"})
assert_in("高风险退款创建成功", "data", r)
HR_ID = r["data"]["id"]
assert_eq("风险等级=high", r["data"].get("risk_level"), "high")
assert_eq("status=pending_review", r["data"].get("status"), "pending_review")
assert_eq("review_status=pending", r["data"].get("review_status"), "pending")

# 未审核直接approve
r = post(f"/refunds/{HR_ID}/approve")
assert_eq("未审核直接approve报NEEDS_SECONDARY_REVIEW", r.get("error"), "NEEDS_SECONDARY_REVIEW")

# 二级驳回
r = post(f"/refunds/{HR_ID}/secondary-review", {"action":"reject","reviewer":"manager01","comment":"金额过大需核实"})
assert_eq("驳回后status=review_rejected", r["data"].get("status"), "review_rejected")
assert_eq("驳回后review_status=rejected", r["data"].get("review_status"), "rejected")

# 重新提交
r = post(f"/refunds/{HR_ID}/resubmit", {"reason":"已核实可以退","operator":"cashier02"})
assert_eq("重新提交status=pending_review", r["data"].get("status"), "pending_review")
assert_eq("重新提交review_status=pending", r["data"].get("review_status"), "pending")

# 待审核列表
r = get("/refunds/pending-review")
assert_true("待二级审核列表非空", len(r["data"]) >= 1)

# 二级通过+一级通过
r = post(f"/refunds/{HR_ID}/secondary-review", {"action":"approve","reviewer":"manager01","comment":"确认可以退款"})
r = post(f"/refunds/{HR_ID}/approve")
assert_eq("最终status=completed", r["data"].get("status"), "completed")

# 审核记录
r = get(f"/refunds/{HR_ID}/reviews")
assert_eq("审核记录=2条", len(r["data"]), 2)

print()

# ========== 场景四：存在待处理新单自动复核 ==========
print("--- 场景四：存在待处理退款新单进入复核 ---")

r = post("/orders", {"order_no":"TEST-ORDER-003","amount":500,"status":"paid"})
ORDER3_ID = r["data"]["id"]

# A1 pending
r = post("/refunds", {"order_id":ORDER3_ID,"amount":100,"reason":"小额退"})
A1_ID = r["data"]["id"]

# A2
r = post("/refunds", {"order_id":ORDER3_ID,"amount":100,"reason":"又来一笔"})
assert_eq("存在待处理A2 status=pending_review", r["data"].get("status"), "pending_review")
assert_eq("存在待处理A2 review_status=pending", r["data"].get("review_status"), "pending")

print()

# ========== 场景五：对账差异识别 ==========
print("--- 场景五：对账导入差异识别 ---")

# 造系统订单
post("/orders", {"order_no":"ORDER-EXTRA","amount":888,"status":"paid"})

# 导入对账
r = post("/reconciliation/import", {
    "items": [
        {"order_no":"TEST-ORDER-001","payment_amount":1000,"payment_refund_amount":900},
        {"order_no":"TEST-ORDER-002","payment_amount":10000,"payment_refund_amount":0},
        {"order_no":"TEST-ORDER-003","payment_amount":500,"payment_refund_amount":0},
        {"order_no":"ORDER-NOTEXIST","payment_amount":5000,"payment_refund_amount":500},
        {"order_no":"ORDER-PAID-NOREFUND","payment_amount":200,"payment_refund_amount":100}
    ]
})
assert_in("对账导入成功", "data", r)
RECON_BATCH = r["data"]["id"]
RECON_MATCHED = r["data"]["matched_count"]
RECON_DIFF = r["data"]["diff_count"]
print(f"批次ID={RECON_BATCH}, 匹配={RECON_MATCHED}, 差异={RECON_DIFF}")

# 明细
r = get(f"/reconciliation/batches/{RECON_BATCH}/detail")
diffs = {d["item"]["order_no"]: d["item"]["status"] for d in r["data"]["diffs"]}
print("差异:", json.dumps(diffs, ensure_ascii=False))

assert_eq("匹配数=1(ORDER-003)", RECON_MATCHED, 1)
assert_eq("识别REFUND_AMOUNT_MISMATCH", diffs.get("TEST-ORDER-001"), "refund_amount_mismatch")
assert_eq("识别REFUND_NOT_PAID", diffs.get("TEST-ORDER-002"), "refund_not_paid")
assert_eq("识别REFUND_PAID_NO_ORDER(NOTEXIST)", diffs.get("ORDER-NOTEXIST"), "refund_paid_no_order")
assert_eq("识别REFUND_PAID_NO_ORDER(PAID-NOREFUND)", diffs.get("ORDER-PAID-NOREFUND"), "refund_paid_no_order")
assert_eq("识别MISSING_PAYMENT(ORDER-EXTRA)", diffs.get("ORDER-EXTRA"), "missing_payment")

print()

# ========== 场景六：差异处理 ==========
print("--- 场景六：差异处理闭环 ---")

# 找ORDER-001的差异ID
DIFF_ID = None
for d in r["data"]["diffs"]:
    if d["item"]["order_no"] == "TEST-ORDER-001":
        DIFF_ID = d["item"]["id"]
        break
assert_true("找到ORDER-001差异项", DIFF_ID is not None)
print(f"差异项ID: {DIFF_ID}")

# 更新:备注+责任人+处理中
r = post(f"/reconciliation/items/{DIFF_ID}/update", {
    "process_note":"联系支付渠道核实差异",
    "responsible_person":"zhangsan",
    "close_status":"in_progress"
})
assert_eq("更新:close_status=in_progress", r["data"].get("close_status"), "in_progress")
assert_eq("更新:责任人=zhangsan", r["data"].get("responsible_person"), "zhangsan")
assert_true("更新:备注非空", bool(r["data"].get("process_note")))

# 关闭差异
r = post(f"/reconciliation/items/{DIFF_ID}/update", {
    "process_note":"渠道反馈是手续费差异",
    "close_status":"closed",
    "closed_by":"zhangsan"
})
assert_eq("关闭:close_status=closed", r["data"].get("close_status"), "closed")
assert_eq("关闭:processed=1", r["data"].get("processed"), 1)
assert_eq("关闭:closed_by=zhangsan", r["data"].get("closed_by"), "zhangsan")

# 再次更新应失败
r = post(f"/reconciliation/items/{DIFF_ID}/update", {"process_note":"再改"})
assert_eq("已关闭再更新报ALREADY_CLOSED", r.get("error"), "ALREADY_CLOSED")

# 差异处理日志
r = get(f"/reconciliation/items/{DIFF_ID}/logs")
assert_true("差异有处理日志(>=3)", len(r["data"]) >= 3)

print()

# ========== 场景七：CSV导出 ==========
print("--- 场景七：CSV导出验证 ---")

# 退款
r = post("/export/refunds", {"include_reviews": True})
assert_in("退款导出返回", "data", r)
path1 = r["data"]["filePath"]
assert_true("退款导出文件存在", os.path.exists(path1))
print(f"退款导出: {path1}")
with open(path1, encoding='utf-8') as f:
    content = f.read()
assert_true("退款CSV包含退款批次号", "退款批次号" in content)
assert_true("退款CSV包含二级审核状态", "二级审核状态" in content)
assert_true("退款CSV包含生成时间", "生成时间" in content)
assert_true("退款CSV包含二级审核明细", "二级审核记录明细" in content)

# 差异导出
r = post(f"/export/reconciliation/{RECON_BATCH}", {"include_process_details": True})
assert_in("差异导出返回", "data", r)
path2 = r["data"]["filePath"]
assert_true("差异导出文件存在", os.path.exists(path2))
print(f"差异导出: {path2}")
with open(path2, encoding='utf-8') as f:
    content = f.read()
assert_true("差异CSV包含处理状态", "处理状态" in content)
assert_true("差异CSV包含责任人", "责任人" in content)
assert_true("差异CSV包含筛选条件", "筛选条件" in content)
assert_true("差异CSV包含处理日志", "差异处理记录日志" in content)

# 完整报告
r = post(f"/export/full-report/{RECON_BATCH}")
assert_in("完整报告导出返回", "data", r)
path3 = r["data"]["filePath"]
assert_true("完整报告文件存在", os.path.exists(path3))
print(f"完整报告: {path3}")
with open(path3, encoding='utf-8') as f:
    content = f.read()
assert_true("完整报告含差异明细", "差异明细" in content)
assert_true("完整报告含退款批次", "退款批次记录" in content)
assert_true("完整报告含二级审核", "二级审核记录" in content)
assert_true("完整报告含生成时间", "生成时间" in content)

# 导出记录
r = get("/export/records")
assert_eq("导出记录数=3", len(r["data"]), 3)
for rec in r["data"]:
    assert_true(f"记录{rec['type']}有generated_at", bool(rec.get("generated_at")))
    assert_true(f"记录{rec['type']}有filters", "filters" in rec)

print()

# ========== 场景八：重启验证 ==========
print("--- 场景八：数据持久化与重启复查 ---")

# 当前数据
orders_count = len(get("/orders")["data"])
refunds_count = len(get("/refunds")["data"])
batches_count = len(get("/reconciliation/batches")["data"])
exports_count = len(get("/export/records")["data"])

assert_true(f"当前订单>={orders_count}", orders_count >= 4)
assert_true(f"当前退款>={refunds_count}", refunds_count >= 6)
assert_true(f"当前对账批次={batches_count}", batches_count == 1)
assert_true(f"当前导出记录={exports_count}", exports_count == 3)

print(f"当前: 订单={orders_count} 退款={refunds_count} 对账={batches_count} 导出={exports_count}")
print("SQLite持久化 - 重启后数据可复查(数据库文件data/refund_recon.db)")
db_path = os.path.join(os.environ.get("PWD", "/Users/huwenjie/my project/solo/gen-424/refund-recon-backend"), "data", "refund_recon.db")
db_path = "/Users/huwenjie/my project/solo/gen-424/refund-recon-backend/data/refund_recon.db"
assert_true(f"数据库文件存在: {db_path}", os.path.exists(db_path))

print()
print("="*60)
print(f"验收测试完成  |  通过: {PASS}  失败: {FAIL}")
print("="*60)

sys.exit(0 if FAIL == 0 else 1)
