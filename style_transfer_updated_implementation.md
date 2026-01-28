# "做同款"功能更新说明

## 📝 更新内容

根据用户补充的需求，对"做同款"功能进行了以下调整：

### 1. 按钮展示位置调整

**原方案**：
- 按钮在相册缩略图上悬停时显示（桌面端和移动端）
- 位置：缩略图右上角，与放大、删除按钮并列

**新方案**：
- ✅ 按钮**仅在移动端**查看相册大图（Lightbox）时展示
- ✅ 位置：Lightbox 底部中央，大按钮样式
- ✅ 桌面端不显示该按钮（使用 `md:hidden` 隐藏）

### 2. 未激活机体的自动激活逻辑

**新增功能**：
- ✅ 如果用户在未激活的机体（系统模板）上使用"做同款"功能
- ✅ 系统会自动激活该机体（创建用户私人副本）
- ✅ 生成的图片存储到用户的私人相册内
- ✅ 如果用户已经激活过该机体，则使用已激活的副本

---

## 🔧 技术实现细节

### 1. UI 层修改（ModelDetail.tsx）

#### Lightbox 组件更新

```typescript
function Lightbox({ src, onClose, onStyleTransfer, showStyleTransfer }: { 
  src: string; 
  onClose: () => void;
  onStyleTransfer?: () => void;
  showStyleTransfer?: boolean;
}) {
  return (
    <motion.div className="fixed inset-0 z-[200] bg-black/95 flex items-center justify-center p-4 backdrop-blur-md">
      {/* 关闭按钮 */}
      <button className="absolute top-4 right-4">
        <X size={32} />
      </button>
      
      {/* 做同款按钮（仅移动端显示） */}
      {showStyleTransfer && onStyleTransfer && (
        <button 
          className="absolute bottom-8 left-1/2 -translate-x-1/2 md:hidden flex items-center gap-2 px-6 py-3 bg-primary-accent hover:bg-primary-accent-hover text-black font-bold"
          onClick={(e) => {
            e.stopPropagation();
            onStyleTransfer();
          }}
        >
          <Wand2 size={18} />
          <span>做同款</span>
        </button>
      )}
      
      {/* 图片显示 */}
      <LazyImage src={src} className="max-w-full max-h-full object-contain" />
    </motion.div>
  );
}
```

#### Lightbox 调用更新

```typescript
<Lightbox 
  src={lightboxImage} 
  onClose={() => setLightboxImage(null)}
  onStyleTransfer={onStyleTransfer ? () => handleStyleTransferClick(lightboxImage) : undefined}
  showStyleTransfer={isLoggedIn && !!onStyleTransfer}
/>
```

#### 移除缩略图上的按钮

- 从相册缩略图的悬停操作按钮组中移除了"做同款"按钮
- 仅保留"放大"和"删除"按钮

---

### 2. 应用层修改（App.tsx）

#### handleStyleTransfer 函数更新

```typescript
const handleStyleTransfer = async (referenceImageUrl: string, subjectFile: File) => {
  if (!selectedModel || !user) return;
  
  // 检查积分
  const cost = creditSettings?.ai_generation_costs?.['default'] || 10;
  if ((user.credits || 0) < cost) {
      setToastMessage(`积分不足。需要: ${cost}, 当前: ${user.credits || 0}`);
      return;
  }
  
  try {
     // 如果机体未激活，先激活机体
     let targetModel = selectedModel;
     
     if (!selectedModel.ownerId || selectedModel.ownerId !== user.id) {
         // 检查是否已经激活过该机体
         const alreadyActivated = models.some(m => 
           m.ownerId === user.id && m.sourceId === selectedModel.id
         );
         
         if (alreadyActivated) {
             // 找到已激活的机体
             const activatedModel = models.find(m => 
               m.ownerId === user.id && m.sourceId === selectedModel.id
             );
             if (activatedModel) {
                 targetModel = activatedModel;
                 setToastMessage("使用已激活的机体...");
             }
         } else {
             // 自动激活机体
             setToastMessage("正在激活机体...");
             
             // 复制封面图到初始相册
             let initialGallery: any[] = [];
             if (selectedModel.coverImage) {
                 const coverItem = selectedModel.gallery.find(item => {
                     const url = typeof item === 'string' ? item : item.url;
                     return url === selectedModel.coverImage;
                 });
                 if (coverItem) {
                     initialGallery = [coverItem];
                 }
             }
             
             // 创建新的用户机体
             const newModel: Model = {
               ...selectedModel,
               id: `${selectedModel.id}_${user.id}_${Date.now()}`,
               ownerId: user.id,
               sourceId: selectedModel.id,
               status: 'lit',
               gallery: initialGallery,
             };
             
             // 保存到数据库
             const newModels = [...models, newModel];
             setModels(newModels);
             await saveModel(newModel);
             
             targetModel = newModel;
             setSelectedModel(newModel);
             setToastMessage("机体已激活");
         }
     }
     
     // 提交风格迁移任务
     await submitStyleTransferTask(targetModel, referenceImageUrl, subjectFile);
     setToastMessage("风格迁移任务已提交");
  } catch (e) {
      console.error("Style transfer task submission failed", e);
      setToastMessage("任务提交失败");
  }
};
```

---

## 🎯 功能流程

### 场景 1: 已激活机体使用做同款

1. 用户在已激活的机体相册中查看大图
2. 点击底部"做同款"按钮
3. 选择主体图片
4. 系统直接提交风格迁移任务
5. 生成的图片添加到当前机体的相册

### 场景 2: 未激活机体使用做同款

1. 用户在系统模板（未激活）的相册中查看大图
2. 点击底部"做同款"按钮
3. 系统检测到机体未激活
4. **自动激活机体**（创建用户私人副本）
5. 提示"机体已激活"
6. 选择主体图片
7. 系统提交风格迁移任务
8. 生成的图片添加到**用户私人机体**的相册

### 场景 3: 已激活过的机体再次使用做同款

1. 用户在系统模板中查看大图
2. 点击"做同款"按钮
3. 系统检测到用户已有该机体的激活副本
4. 自动切换到已激活的副本
5. 提示"使用已激活的机体..."
6. 选择主体图片
7. 生成的图片添加到已激活的副本相册

---

## 🎨 UI/UX 设计

### 移动端 Lightbox 按钮样式

```css
.style-transfer-button {
  position: absolute;
  bottom: 2rem;
  left: 50%;
  transform: translateX(-50%);
  
  display: flex;
  align-items: center;
  gap: 0.5rem;
  
  padding: 0.75rem 1.5rem;
  
  background: #00ECD4; /* primary-accent */
  color: #000;
  font-weight: bold;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.875rem;
  
  box-shadow: 0 0 20px rgba(0, 236, 212, 0.5);
  
  transition: all 200ms;
}

.style-transfer-button:hover {
  background: #00D9C4; /* primary-accent-hover */
}

/* 桌面端隐藏 */
@media (min-width: 768px) {
  .style-transfer-button {
    display: none;
  }
}
```

### 按钮位置示意

```
┌─────────────────────────────────────┐
│  [X]                                │  ← 关闭按钮（右上角）
│                                     │
│                                     │
│          [图片显示区域]              │
│                                     │
│                                     │
│                                     │
│         [✨ 做同款]                  │  ← 做同款按钮（底部中央，仅移动端）
└─────────────────────────────────────┘
```

---

## 📱 响应式设计

### 桌面端（≥768px）
- ❌ 不显示"做同款"按钮
- 用户需要通过其他方式使用该功能（未来可能添加）

### 移动端（<768px）
- ✅ 显示"做同款"按钮
- 按钮位于 Lightbox 底部中央
- 大按钮样式，易于点击

---

## 🔐 权限控制

### 显示条件

```typescript
showStyleTransfer={isLoggedIn && !!onStyleTransfer}
```

- 用户必须已登录
- `onStyleTransfer` 回调函数必须存在

### 激活条件

- 用户必须有足够积分（默认 10 积分）
- 系统会自动检查并激活机体（如需要）

---

## 💾 数据存储

### 系统模板（未激活）

```typescript
{
  id: "rx-78-2",
  name: "RX-78-2 高达",
  ownerId: undefined,  // 系统模板无所有者
  sourceId: undefined,
  gallery: [...],
  coverImage: "..."
}
```

### 用户激活副本

```typescript
{
  id: "rx-78-2_user123_1234567890",  // 唯一 ID
  name: "RX-78-2 高达",
  ownerId: "user123",                 // 用户 ID
  sourceId: "rx-78-2",                // 源模板 ID
  status: "lit",                      // 激活状态
  gallery: [...],                     // 用户私人相册
  coverImage: "..."
}
```

### 生成图片存储位置

- **未激活机体**: 自动激活后，图片存储到新创建的用户副本相册
- **已激活机体**: 图片存储到现有的用户副本相册
- **存储路径**: Supabase Storage 的 `models` bucket

---

## 🧪 测试场景

### 测试 1: 移动端显示按钮

1. 在移动设备或浏览器移动模式下访问
2. 打开任意相册，点击图片查看大图
3. ✅ 验证底部显示"做同款"按钮
4. ✅ 验证按钮样式正确（青色背景，黑色文字）

### 测试 2: 桌面端隐藏按钮

1. 在桌面浏览器中访问
2. 打开任意相册，点击图片查看大图
3. ✅ 验证底部不显示"做同款"按钮

### 测试 3: 未激活机体自动激活

1. 登录用户账号
2. 在市场视图中选择一个未激活的系统模板
3. 查看大图，点击"做同款"
4. ✅ 验证提示"正在激活机体..."
5. ✅ 验证提示"机体已激活"
6. 选择主体图片
7. ✅ 验证任务提交成功
8. ✅ 验证生成的图片添加到用户私人相册

### 测试 4: 已激活机体直接使用

1. 在出击机库中选择已激活的机体
2. 查看大图，点击"做同款"
3. 选择主体图片
4. ✅ 验证任务直接提交，无激活提示
5. ✅ 验证生成的图片添加到当前相册

### 测试 5: 重复激活检测

1. 激活一个系统模板
2. 返回市场视图，再次选择同一个系统模板
3. 查看大图，点击"做同款"
4. ✅ 验证提示"使用已激活的机体..."
5. ✅ 验证使用已存在的副本，不创建新副本

---

## 🚀 部署注意事项

### 1. 前端代码

- 已修改 `ModelDetail.tsx` 和 `App.tsx`
- 需要重新构建前端应用
- 确保 Tailwind CSS 的 `md:` 断点正确配置

### 2. 后端无需修改

- 后端 Edge Function 无需修改
- 风格迁移 API 逻辑保持不变

### 3. 数据库无需修改

- 使用现有的 Model 数据结构
- 激活逻辑与现有的激活功能一致

---

## 📊 用户体验改进

### 优点

1. **移动端优化**: 大按钮更易于点击，符合移动端操作习惯
2. **自动激活**: 减少用户操作步骤，无需手动激活机体
3. **智能检测**: 避免重复激活，自动使用已存在的副本
4. **清晰反馈**: 每个步骤都有明确的提示信息

### 潜在改进

1. **桌面端支持**: 未来可考虑在桌面端添加右键菜单或其他方式
2. **批量处理**: 支持一次选择多张参考图
3. **预览功能**: 在提交前预览参考图和主体图
4. **历史记录**: 记录用户的风格迁移历史

---

## 🔄 与原实现的差异

| 特性 | 原实现 | 新实现 |
|------|--------|--------|
| 按钮位置 | 缩略图悬停 | Lightbox 底部 |
| 显示平台 | 桌面端 + 移动端 | 仅移动端 |
| 按钮样式 | 小图标按钮 | 大文字按钮 |
| 未激活机体 | 需手动激活 | 自动激活 |
| 存储位置 | 当前相册 | 用户私人相册 |
| 重复激活 | 可能重复 | 智能检测避免 |

---

## 📝 更新日志

### v2.0 - 2025-01-28

- ✅ 将"做同款"按钮移至 Lightbox
- ✅ 仅在移动端显示按钮
- ✅ 添加未激活机体自动激活逻辑
- ✅ 添加重复激活检测
- ✅ 优化用户体验和反馈信息

### v1.0 - 2025-01-28

- ✅ 初始实现"做同款"功能
- ✅ 后端风格迁移 API 集成
- ✅ 前端任务管理和轮询
- ✅ 积分系统集成

---

## 🎉 总结

通过本次更新，"做同款"功能更加符合移动端用户的使用习惯，同时简化了用户操作流程。自动激活机体的逻辑确保了用户无需手动管理机体激活状态，系统会智能地处理所有细节。

所有修改已完成并准备提交到代码仓库。
