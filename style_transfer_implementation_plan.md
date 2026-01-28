# 做同款功能技术实施方案

## 一、需求分析

### 1.1 功能目标
在待机机库的相册图片上添加"做同款"按钮，点击后触发风格迁移功能，交互逻辑与现有的"模型数字化"功能保持一致。

### 1.2 API 接口说明
- **接口地址**: `https://hbm3grff54.coze.site/run`
- **请求方法**: POST
- **请求头**:
  - `Authorization: Bearer <YOUR_TOKEN>`
  - `Content-Type: application/json`
- **请求参数**:
  - `reference_image` (必填): 参考图片，用于提取光影、配色、拍摄角度、背景等特征
  - `subject_image` (必填): 主体图片，需要进行风格迁移的主体
  - `prompt` (可选): 图片生成提示词，默认值："保持主体不变，按照参考图的光影、配色、拍摄角度、背景，生成图片"
  - `watermark` (可选): 是否添加水印，默认值："false"

## 二、现有模型数字化功能分析

### 2.1 核心流程
1. **用户触发**: 用户点击"模型数字化"按钮上传参考图片
2. **积分检查**: 检查用户积分是否足够（默认消耗 10 积分）
3. **确认对话框**: 显示积分消耗确认对话框
4. **图片压缩**: 使用 `imageCompression` 压缩图片到 0.5MB，最大尺寸 1024px
5. **图片上传**: 将压缩后的图片上传到 Supabase Storage
6. **任务提交**: 调用 `submitAICoverTask` 提交异步任务
7. **后台处理**: 通过 `useScrapeTasks` hook 管理任务状态
8. **轮询检查**: 每 15 秒轮询一次任务状态
9. **结果更新**: 任务完成后自动更新模型封面图

### 2.2 关键技术组件
- **任务管理**: `useScrapeTasks` hook
- **状态存储**: `taskStore` (Zustand)
- **API 调用**: `submitCoverGenerationJob` + `checkCoverGenerationJob`
- **UI 反馈**: 任务进度指示器 `TaskProgressIndicator`

## 三、做同款功能设计方案

### 3.1 功能位置
在 `ModelDetail.tsx` 的相册图片瀑布流中，每张图片的悬停操作区域添加"做同款"按钮。

### 3.2 交互流程
1. **触发条件**: 用户必须已登录且已激活该机体
2. **按钮显示**: 鼠标悬停在相册图片上时显示"做同款"按钮（与放大、删除按钮并列）
3. **文件选择**: 点击按钮后弹出文件选择器，让用户选择主体图片
4. **积分确认**: 显示积分消耗确认对话框
5. **任务提交**: 确认后提交风格迁移任务
6. **进度显示**: 通过 `TaskProgressIndicator` 显示任务进度
7. **结果处理**: 任务完成后将生成的图片添加到相册

### 3.3 技术实现要点

#### 3.3.1 新增 API 函数
在 `src/lib/api.ts` 中添加风格迁移相关函数：

```typescript
export async function submitStyleTransferJob(
  referenceImagePath: string, 
  subjectImagePath: string
): Promise<string> {
  // 调用后端 Edge Function
  // 后端负责调用 Coze API 并返回 jobId
}

export async function checkStyleTransferJob(jobId: string): Promise<{
  status: 'pending' | 'processing' | 'completed' | 'failed';
  result?: any;
  error?: string;
}> {
  // 查询任务状态
}
```

#### 3.3.2 扩展 useScrapeTasks Hook
在 `useScrapeTasks.ts` 中添加 `submitStyleTransferTask` 方法：

```typescript
const submitStyleTransferTask = useCallback(async (
  album: Model, 
  referenceImageUrl: string,
  subjectFile: File
) => {
  const clientTaskId = `style_transfer_${Date.now()}`;
  
  // 1. 创建任务
  const task: ScrapeTask = {
    id: clientTaskId,
    type: 'style_transfer',
    status: 'pending',
    progress: 5,
    message: '正在准备...',
    createdAt: new Date().toISOString(),
    albumId: album.id,
    albumName: album.name,
  };
  addTask(task);

  try {
    // 2. 压缩并上传主体图片
    updateTask(clientTaskId, { message: '正在压缩主体图片...' });
    const compressedFile = await imageCompression(subjectFile, {
      maxSizeMB: 0.5,
      maxWidthOrHeight: 1024,
      useWebWorker: true
    });

    updateTask(clientTaskId, { message: '正在上传主体图片...' });
    const subjectPath = await uploadImage(compressedFile);

    // 3. 提交风格迁移任务
    updateTask(clientTaskId, { message: '正在提交风格迁移任务...' });
    const serverJobId = await submitStyleTransferJob(referenceImageUrl, subjectPath);
    
    updateTask(clientTaskId, { 
      id: serverJobId,
      status: 'processing',
      progress: 15,
      message: 'AI 正在生成中...'
    });
    
    toast.success('风格迁移任务已提交');
    return serverJobId;
  } catch (error: any) {
    updateTask(clientTaskId, { 
      status: 'failed', 
      message: '提交失败', 
      error: error.message 
    });
    toast.error('任务提交失败');
    throw error;
  }
}, [addTask, updateTask]);
```

#### 3.3.3 修改 ModelDetail 组件
在相册图片的操作按钮区域添加"做同款"按钮：

```tsx
{/* 在 Overlay Actions 中添加 */}
<div className="absolute top-2 right-2 flex space-x-2 opacity-0 group-hover:opacity-100 transition-opacity">
  {/* 现有的放大按钮 */}
  <button onClick={...}>
    <Maximize2 size={14} />
  </button>
  
  {/* 新增：做同款按钮 */}
  {isActivated && (
    <button 
      onClick={(e) => {
        e.stopPropagation();
        handleStyleTransferClick(fullSrc);
      }}
      className="p-1.5 bg-black/50 hover:bg-primary-accent text-white rounded-none backdrop-blur-sm transition-colors"
      title="做同款"
    >
      <Wand2 size={14} />
    </button>
  )}
  
  {/* 现有的删除按钮 */}
  {isActivated && (
    <button onClick={...}>
      <Trash2 size={14} />
    </button>
  )}
</div>
```

#### 3.3.4 后端 Edge Function
在 Supabase Functions 中创建新的 Edge Function：

```typescript
// supabase/functions/submit-style-transfer/index.ts
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'

const STYLE_TRANSFER_API = 'https://hbm3grff54.coze.site/run'
const STYLE_TRANSFER_TOKEN = Deno.env.get('STYLE_TRANSFER_API_TOKEN')

serve(async (req) => {
  const { referenceImagePath, subjectImagePath } = await req.json()
  
  // 1. 获取图片的公开 URL
  const referenceUrl = await getPublicUrl(referenceImagePath)
  const subjectUrl = await getPublicUrl(subjectImagePath)
  
  // 2. 调用 Coze API
  const response = await fetch(STYLE_TRANSFER_API, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${STYLE_TRANSFER_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      reference_image: referenceUrl,
      subject_image: subjectUrl,
      prompt: '保持主体不变，按照参考图的光影、配色、拍摄角度、背景，生成图片',
      watermark: 'false'
    })
  })
  
  const result = await response.json()
  
  // 3. 存储任务到数据库并返回 jobId
  const jobId = await createJobRecord(result)
  
  return new Response(JSON.stringify({ jobId }), {
    headers: { 'Content-Type': 'application/json' }
  })
})
```

### 3.4 数据库设计
复用现有的 `coze_jobs` 表，添加 `job_type` 字段区分不同类型的任务：
- `ai_cover_generation`: 模型数字化
- `style_transfer`: 做同款

### 3.5 积分消耗
- 与模型数字化功能保持一致，默认消耗 10 积分
- 可在系统设置中配置不同的消耗值

## 四、实施步骤

1. **后端开发**
   - 创建 `submit-style-transfer` Edge Function
   - 创建 `check-style-transfer` Edge Function
   - 配置环境变量 `STYLE_TRANSFER_API_TOKEN`

2. **前端 API 层**
   - 在 `api.ts` 中添加 `submitStyleTransferJob` 和 `checkStyleTransferJob`

3. **任务管理层**
   - 在 `useScrapeTasks.ts` 中添加 `submitStyleTransferTask`
   - 在轮询逻辑中添加 `style_transfer` 类型的处理

4. **UI 层**
   - 在 `ModelDetail.tsx` 中添加"做同款"按钮
   - 添加文件选择和积分确认逻辑
   - 处理任务完成后的图片添加

5. **测试验证**
   - 测试完整流程
   - 测试积分扣除
   - 测试错误处理

## 五、注意事项

1. **API Token 安全**: 风格迁移 API Token 必须存储在后端环境变量中，不能暴露在前端
2. **图片 URL 处理**: Coze API 需要公开可访问的图片 URL，需要生成 Supabase Storage 的签名 URL
3. **任务类型扩展**: 在 `taskStore.ts` 中的 `ScrapeTask` 类型定义中添加 `'style_transfer'` 类型
4. **错误处理**: 需要处理 API 调用失败、积分不足、网络错误等各种异常情况
5. **用户体验**: 保持与模型数字化功能一致的交互体验和视觉反馈

## 六、优化建议

1. **批量处理**: 未来可支持批量选择多张相册图片进行风格迁移
2. **预览功能**: 在提交前可以预览参考图片和主体图片
3. **历史记录**: 记录用户的风格迁移历史，方便查看和管理
4. **样式模板**: 提供预设的风格模板，用户可以直接选择而不需要上传参考图
