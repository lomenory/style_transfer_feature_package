# 做同款功能部署指南

## 一、环境变量配置

在 Supabase 项目的 Edge Functions 环境变量中添加：

```bash
STYLE_TRANSFER_API_TOKEN=<您的风格迁移API Token>
```

**重要提示**: 请将 `<您的风格迁移API Token>` 替换为您从风格迁移 API 提供商获取的实际 Token。

### 配置步骤

1. 登录 Supabase Dashboard
2. 进入项目设置 (Project Settings)
3. 选择 Edge Functions
4. 在 Secrets 部分添加环境变量：
   - Key: `STYLE_TRANSFER_API_TOKEN`
   - Value: 您的 API Token

## 二、部署后端 Edge Function

代码已经集成到 `supabase/functions/server/index.tsx` 中，无需单独部署新的 Function。

只需重新部署现有的 server function：

```bash
cd /home/ubuntu/Aeprsystem
supabase functions deploy server
```

## 三、前端部署

前端代码已经推送到 GitHub 仓库，如果您使用 Vercel 或其他 CI/CD 平台，会自动触发部署。

如果需要手动部署：

```bash
cd /home/ubuntu/Aeprsystem
pnpm install
pnpm build
```

## 四、功能测试

### 测试步骤

1. **登录系统**
   - 确保用户已登录且有足够积分（默认消耗 10 积分）

2. **使用做同款功能（移动端）**
   - 在移动设备或浏览器移动模式下访问
   - 选择任意机体（已激活或未激活均可）
   - 点击相册图片查看大图（Lightbox）
   - 点击底部的"做同款"按钮
   - 如果机体未激活，系统会自动激活
   - 选择要进行风格迁移的主体图片
   - 系统会自动提交任务并扣除积分

**注意**: 做同款按钮仅在移动端显示，桌面端不可见

4. **查看任务进度**
   - 任务会在后台异步处理
   - 可以在任务进度指示器中查看状态
   - 任务完成后，生成的图片会自动添加到相册

5. **验证结果**
   - 检查相册中是否出现新生成的图片
   - 验证图片是否符合预期的风格迁移效果

### 测试 API 连接

可以使用以下命令测试风格迁移 API 是否正常工作：

```bash
curl --location 'https://hbm3grff54.coze.site/run' \
  --header 'Authorization: Bearer <YOUR_TOKEN>' \
  --header 'Content-Type: application/json' \
  --data '{
    "reference_image": "https://example.com/reference.jpg",
    "subject_image": "https://example.com/subject.jpg",
    "prompt": "保持主体不变，按照参考图的光影、配色、拍摄角度、背景，生成图片",
    "watermark": "false"
  }'
```

## 五、故障排查

### 1. 任务提交失败

**可能原因**:
- API Token 未配置或配置错误
- 用户积分不足
- 图片 URL 无法访问

**解决方法**:
- 检查环境变量配置
- 确认用户积分余额
- 查看浏览器控制台和服务器日志

### 2. 任务一直处于处理中

**可能原因**:
- 风格迁移 API 响应超时
- 网络连接问题
- API 服务异常

**解决方法**:
- 检查 API 服务状态
- 查看 Edge Function 日志
- 任务会在 4 分钟后自动超时并退款

### 3. 生成的图片未添加到相册

**可能原因**:
- 图片下载失败
- 存储上传失败
- 前端轮询未正确解析结果

**解决方法**:
- 检查 Supabase Storage 配置
- 查看浏览器控制台错误
- 检查任务结果的数据格式

## 六、监控和日志

### 查看 Edge Function 日志

```bash
supabase functions logs server --follow
```

### 查看任务状态

在浏览器开发者工具中：
1. 打开 Console
2. 查找以 "Style Transfer" 开头的日志
3. 检查任务状态和错误信息

### 数据库查询

可以在 Supabase Dashboard 的 SQL Editor 中查询任务记录：

```sql
-- 查询最近的风格迁移任务
SELECT * FROM kv_store_e8e3ddc6 
WHERE key LIKE 'job:%' 
ORDER BY created_at DESC 
LIMIT 10;
```

## 七、性能优化建议

1. **图片压缩**: 已实现，上传前自动压缩到 0.5MB
2. **缓存策略**: 考虑为生成的图片添加 CDN 缓存
3. **并发控制**: 可以限制用户同时进行的风格迁移任务数量
4. **批量处理**: 未来可以支持批量选择多张图片进行风格迁移

## 八、安全注意事项

1. **API Token 保护**: 
   - ✅ Token 存储在后端环境变量中
   - ✅ 前端无法访问 Token
   - ✅ 所有 API 调用通过后端代理

2. **积分验证**:
   - ✅ 后端验证用户积分
   - ✅ 预扣积分机制
   - ✅ 失败自动退款

3. **用户认证**:
   - ✅ 需要登录才能使用
   - ✅ 需要激活机体才能看到按钮
   - ✅ 使用 Supabase Auth 验证

## 九、后续扩展建议

1. **批量处理**: 支持一次选择多张参考图和主体图
2. **样式模板**: 预设常用的风格模板，用户可以直接选择
3. **历史记录**: 记录用户的风格迁移历史，方便查看和管理
4. **高级参数**: 允许用户自定义 prompt 和其他参数
5. **预览功能**: 在提交前预览参考图和主体图
6. **进度详情**: 显示更详细的任务进度信息

## 十、联系支持

如果遇到问题，请提供以下信息：
- 错误信息截图
- 浏览器控制台日志
- Edge Function 日志
- 任务 ID

这将帮助快速定位和解决问题。
