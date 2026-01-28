# "做同款"功能代码包

## 📦 包含内容

本代码包包含了 Aeprsystem 项目中"做同款"功能的所有相关代码和文档。

---

## 📂 文件结构

```
style_transfer_feature_package/
├── README.md                                    # 本文件
├── style_transfer_implementation_plan.md        # 技术实施方案（初版）
├── style_transfer_updated_implementation.md     # 更新说明（移动端优化版）
├── deployment_guide.md                          # 部署指南
├── server_index.tsx                             # 后端 Edge Function（完整文件）
├── api.ts                                       # 前端 API 层（完整文件）
├── taskStore.ts                                 # 任务状态管理（完整文件）
├── useScrapeTasks.ts                            # 任务管理 Hook（完整文件）
├── ModelDetail.tsx                              # 模型详情组件（完整文件）
└── App.tsx                                      # 应用主文件（完整文件）
```

---

## 🔍 文件说明

### 1. 后端代码

#### `server_index.tsx`
- **路径**: `supabase/functions/server/index.tsx`
- **功能**: Supabase Edge Function，处理风格迁移 API 请求
- **关键路由**:
  - `POST /submit-style-transfer` - 提交风格迁移任务
  - `GET /check-style-transfer-job/:jobId` - 查询任务状态

**关键代码段**:
```typescript
// 提交风格迁移任务
if (url.pathname === '/submit-style-transfer' && req.method === 'POST') {
  // 1. 验证用户身份
  // 2. 检查并扣除积分
  // 3. 调用风格迁移 API
  // 4. 下载并存储生成的图片
  // 5. 更新机体相册
  // 6. 失败时退款
}

// 查询任务状态
if (url.pathname.startsWith('/check-style-transfer-job/') && req.method === 'GET') {
  // 返回任务状态和结果
}
```

---

### 2. 前端 API 层

#### `api.ts`
- **路径**: `src/lib/api.ts`
- **功能**: 封装风格迁移 API 调用

**新增函数**:
```typescript
// 提交风格迁移任务
export async function submitStyleTransferJob(
  modelId: string,
  referenceImageUrl: string,
  subjectFile: File
): Promise<{ jobId: string }>

// 查询任务状态
export async function checkStyleTransferJob(
  jobId: string
): Promise<{ status: string; result?: any }>
```

---

### 3. 任务管理层

#### `taskStore.ts`
- **路径**: `src/app/components/async_components/taskStore.ts`
- **功能**: 任务状态类型定义

**新增类型**:
```typescript
export type TaskType = 
  | 'scrape' 
  | 'cover_generation' 
  | 'price_update' 
  | 'style_transfer';  // 新增
```

#### `useScrapeTasks.ts`
- **路径**: `src/app/components/async_components/useScrapeTasks.ts`
- **功能**: 任务管理 Hook，处理异步任务提交和轮询

**新增方法**:
```typescript
// 提交风格迁移任务
const submitStyleTransferTask = async (
  model: Model,
  referenceImageUrl: string,
  subjectFile: File
) => {
  // 1. 调用 API 提交任务
  // 2. 添加到任务队列
  // 3. 开始轮询任务状态
}
```

**轮询逻辑**:
```typescript
// 每 3 秒轮询一次任务状态
if (task.type === 'style_transfer') {
  const result = await checkStyleTransferJob(task.jobId);
  if (result.status === 'completed') {
    // 任务完成，触发回调
  }
}
```

---

### 4. UI 组件层

#### `ModelDetail.tsx`
- **路径**: `src/app/components/ModelDetail.tsx`
- **功能**: 模型详情页面，包含相册和 Lightbox

**关键修改**:

1. **Lightbox 组件更新**:
```typescript
function Lightbox({ src, onClose, onStyleTransfer, showStyleTransfer }) {
  return (
    <div className="fixed inset-0 z-[200] bg-black/95">
      {/* 关闭按钮 */}
      <button className="absolute top-4 right-4">
        <X size={32} />
      </button>
      
      {/* 做同款按钮（仅移动端） */}
      {showStyleTransfer && onStyleTransfer && (
        <button 
          className="absolute bottom-8 left-1/2 -translate-x-1/2 md:hidden"
          onClick={(e) => {
            e.stopPropagation();
            onStyleTransfer();
          }}
        >
          <Wand2 size={18} />
          <span>做同款</span>
        </button>
      )}
      
      <LazyImage src={src} />
    </div>
  );
}
```

2. **文件选择处理**:
```typescript
const handleStyleTransferClick = (referenceImageUrl: string) => {
  if (!isLoggedIn) {
    setShowAuthPrompt(true);
    return;
  }
  
  setCurrentReferenceImage(referenceImageUrl);
  styleTransferInputRef.current?.click();
};

const handleStyleTransferFileChange = async (e) => {
  const file = e.target.files?.[0];
  if (file && currentReferenceImage && onStyleTransfer) {
    await onStyleTransfer(currentReferenceImage, file);
  }
};
```

---

### 5. 应用层

#### `App.tsx`
- **路径**: `src/app/App.tsx`
- **功能**: 应用主文件，连接所有功能

**关键修改**:

1. **handleStyleTransfer 函数**:
```typescript
const handleStyleTransfer = async (referenceImageUrl, subjectFile) => {
  // 检查积分
  if ((user.credits || 0) < cost) {
    setToastMessage(`积分不足。需要: ${cost}, 当前: ${user.credits || 0}`);
    return;
  }
  
  let targetModel = selectedModel;
  
  // 如果机体未激活，自动激活
  if (!selectedModel.ownerId || selectedModel.ownerId !== user.id) {
    const alreadyActivated = models.some(m => 
      m.ownerId === user.id && m.sourceId === selectedModel.id
    );
    
    if (alreadyActivated) {
      // 使用已激活的副本
      targetModel = models.find(m => 
        m.ownerId === user.id && m.sourceId === selectedModel.id
      );
    } else {
      // 创建新的用户副本
      const newModel = {
        ...selectedModel,
        id: `${selectedModel.id}_${user.id}_${Date.now()}`,
        ownerId: user.id,
        sourceId: selectedModel.id,
        status: 'lit',
        gallery: [/* 复制封面图 */],
      };
      await saveModel(newModel);
      targetModel = newModel;
    }
  }
  
  // 提交任务
  await submitStyleTransferTask(targetModel, referenceImageUrl, subjectFile);
};
```

2. **监听任务完成**:
```typescript
useEffect(() => {
  if (completedTasks.length > 0) {
    completedTasks.forEach(task => {
      if (task.type === 'style_transfer') {
        // 刷新机体数据
        loadModels();
        setToastMessage(`相册 ${task.modelName} 的风格迁移已完成`);
      }
    });
  }
}, [completedTasks]);
```

3. **传递回调给 ModelDetail**:
```typescript
<ModelDetail
  model={selectedModel}
  onStyleTransfer={handleStyleTransfer}
  // ... 其他 props
/>
```

---

## 🔧 集成步骤

### 1. 后端集成

将 `server_index.tsx` 中的风格迁移路由代码添加到您的 Edge Function：

```typescript
// 在 server/index.tsx 中添加以下路由

// 提交风格迁移任务
if (url.pathname === '/submit-style-transfer' && req.method === 'POST') {
  // ... 复制完整代码
}

// 查询任务状态
if (url.pathname.startsWith('/check-style-transfer-job/') && req.method === 'GET') {
  // ... 复制完整代码
}
```

**环境变量**:
```bash
STYLE_TRANSFER_API_URL=https://hbm3grff54.coze.site/run
STYLE_TRANSFER_API_TOKEN=your_api_token_here
```

---

### 2. 前端集成

#### 步骤 1: 更新 API 层

在 `src/lib/api.ts` 中添加：
```typescript
export async function submitStyleTransferJob(...)
export async function checkStyleTransferJob(...)
```

#### 步骤 2: 更新任务管理

在 `src/app/components/async_components/taskStore.ts` 中：
```typescript
export type TaskType = ... | 'style_transfer';
```

在 `src/app/components/async_components/useScrapeTasks.ts` 中：
```typescript
const submitStyleTransferTask = async (...) => { ... }
// 在轮询逻辑中添加 style_transfer 处理
// 在 return 中添加 submitStyleTransferTask
```

#### 步骤 3: 更新 UI 组件

在 `src/app/components/ModelDetail.tsx` 中：
```typescript
// 更新 Lightbox 组件
// 添加 handleStyleTransferClick 和 handleStyleTransferFileChange
// 添加文件输入框
// 更新 Lightbox 调用
```

#### 步骤 4: 更新应用层

在 `src/app/App.tsx` 中：
```typescript
// 添加 handleStyleTransfer 函数
// 添加任务完成监听
// 传递 onStyleTransfer 给 ModelDetail
```

---

## 🎯 功能特性

### 1. 移动端优化
- ✅ 按钮仅在移动端显示（`md:hidden`）
- ✅ 位于 Lightbox 底部中央
- ✅ 大按钮样式，易于点击

### 2. 自动激活机体
- ✅ 未激活机体自动创建用户副本
- ✅ 智能检测已激活副本
- ✅ 生成图片存储到用户私人相册

### 3. 异步任务处理
- ✅ 后台异步处理，不阻塞用户操作
- ✅ 实时进度显示
- ✅ 任务完成自动刷新

### 4. 积分管理
- ✅ 提交前检查积分
- ✅ 自动扣除积分
- ✅ 失败自动退款

---

## 📝 API 说明

### 风格迁移 API

**端点**: `https://hbm3grff54.coze.site/run`

**请求**:
```bash
curl -X POST https://hbm3grff54.coze.site/run \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "reference_image": "https://example.com/reference.jpg",
    "subject_image": "https://example.com/subject.jpg",
    "prompt": "保持主体不变，按照参考图的光影、配色、拍摄角度、背景，生成图片",
    "watermark": "false"
  }'
```

**响应**:
```json
{
  "status": "completed",
  "result": {
    "image_url": "https://example.com/generated.jpg"
  }
}
```

---

## 🧪 测试清单

- [ ] 移动端显示"做同款"按钮
- [ ] 桌面端隐藏"做同款"按钮
- [ ] 未激活机体自动激活
- [ ] 已激活机体直接使用
- [ ] 重复激活检测
- [ ] 积分检查和扣除
- [ ] 任务提交成功
- [ ] 任务进度显示
- [ ] 任务完成刷新
- [ ] 生成图片添加到相册
- [ ] 失败时退款

---

## 📚 相关文档

1. **style_transfer_implementation_plan.md** - 初版技术方案
2. **style_transfer_updated_implementation.md** - 移动端优化更新说明
3. **deployment_guide.md** - 部署指南和故障排查

---

## 🔗 关键依赖

### 前端
- React
- TypeScript
- Tailwind CSS
- lucide-react（图标库）
- framer-motion（动画库）

### 后端
- Supabase Edge Functions
- Supabase Storage
- Supabase Auth

---

## 💡 注意事项

1. **API Token 安全**: 确保 API Token 存储在后端环境变量中，不要暴露到前端
2. **图片压缩**: 上传前自动压缩到 0.5MB，最大尺寸 1024px
3. **超时保护**: 任务超过 4 分钟自动超时并退款
4. **积分消耗**: 默认消耗 10 积分，可在系统设置中调整
5. **移动端优化**: 使用 `md:hidden` 确保按钮仅在移动端显示

---

## 🚀 快速开始

### 1. 配置环境变量

在 Supabase Dashboard 中设置：
```
STYLE_TRANSFER_API_URL=https://hbm3grff54.coze.site/run
STYLE_TRANSFER_API_TOKEN=your_token_here
```

### 2. 部署后端

```bash
supabase functions deploy server
```

### 3. 构建前端

```bash
pnpm install
pnpm build
```

### 4. 测试功能

在移动设备或浏览器移动模式下测试"做同款"功能。

---

## 📞 支持

如有问题，请参考：
- **技术方案**: `style_transfer_implementation_plan.md`
- **更新说明**: `style_transfer_updated_implementation.md`
- **部署指南**: `deployment_guide.md`

---

## 📄 许可

本代码包是 Aeprsystem 项目的一部分，遵循项目原有的许可协议。

---

**最后更新**: 2025-01-28  
**版本**: 2.0  
**Commit ID**: 13961d2
