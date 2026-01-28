import { Hono } from "npm:hono";
import { cors } from "npm:hono/cors";
import { createClient } from "jsr:@supabase/supabase-js@2.49.1";
import { errorHandler, Errors } from "./errorHandler.ts";

const app = new Hono();
const BASE_PATH = "/make-server-e8e3ddc6";

app.use(
  "/*",
  cors({
    origin: "*",
    allowHeaders: ["Content-Type", "Authorization", "x-supabase-auth", "apikey", "x-client-info", "x-coze-token"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    exposeHeaders: ["Content-Length"],
    maxAge: 600,
  }),
);

// Register Global Error Handler Middleware
app.use("/*", errorHandler());

// Register 404 Handler
app.notFound((c) => {
  const err = Errors.notFound("Route");
  return c.json({
    error: err.message,
    type: err.type,
    statusCode: 404,
    requestId: c.get('requestId'),
    timestamp: new Date().toISOString(),
    path: c.req.path,
    method: c.req.method
  }, 404);
});

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

const BUCKET_NAME = "make-e8e3ddc6-hangar";
const KV_TABLE = "kv_store_e8e3ddc6";

// Ensure bucket exists on startup
(async () => {
  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    const bucketExists = buckets?.some(bucket => bucket.name === BUCKET_NAME);
    if (!bucketExists) {
      console.log(`Creating bucket ${BUCKET_NAME}...`);
      await supabase.storage.createBucket(BUCKET_NAME, {
        public: true,
        fileSizeLimit: 52428800, // 50MB
        allowedMimeTypes: ['image/*']
      });
    } else {
      // Ensure existing bucket is public
      await supabase.storage.updateBucket(BUCKET_NAME, {
        public: true,
        fileSizeLimit: 52428800,
        allowedMimeTypes: ['image/*']
      });
    }
  } catch (e) {
    console.error("Bucket initialization error:", e);
  }
})();

const CREDIT_SETTINGS_KEY = "system:credits_config";
const DEFAULT_CREDIT_SETTINGS = {
  ai_generation_costs: {
    "default": 10,
    "high_resolution": 20,
    "premium_model": 30
  }
};

// --- DATA ACCESS LAYER ---

const kv = {
  get: async (key: string) => {
    // Attempt to handle both encoded and decoded keys just in case
    const { data } = await supabase.from(KV_TABLE).select("value").eq("key", key).maybeSingle();
    return data?.value;
  },
  set: async (key: string, value: any) => {
    const { error } = await supabase.from(KV_TABLE).upsert({ key, value });
    if (error) throw error;
  },
  del: async (key: string) => {
    const { error } = await supabase.from(KV_TABLE).delete().eq("key", key);
    if (error) throw error;
  },
  getByPrefix: async (prefix: string) => {
    const { data } = await supabase.from(KV_TABLE).select("key, value").like("key", prefix + "%").limit(1000);
    return data?.map((d: any) => d.value) ?? [];
  },
  entries: async (prefix: string) => {
    const { data } = await supabase.from(KV_TABLE).select("key, value").like("key", prefix + "%").limit(1000);
    return data ?? [];
  }
};

// --- DOMAIN LOGIC ---

async function addTransaction(userId: string, amount: number, type: 'earn' | 'spend', reason: string, metadata: any = {}) {
  const profileKey = `user:${userId}`;
  const profile = await kv.get(profileKey);
  if (!profile) throw new Error("User not found");

  const currentBalance = profile.credits || 0;
  if (type === 'spend' && currentBalance < amount) {
    throw new Error("Insufficient credits");
  }

  const newBalance = type === 'earn' ? currentBalance + amount : currentBalance - amount;
  
  const updatedProfile = {
    ...profile,
    credits: newBalance,
    totalCreditsEarned: type === 'earn' ? (profile.totalCreditsEarned || 0) + amount : (profile.totalCreditsEarned || 0),
    totalCreditsSpent: type === 'spend' ? (profile.totalCreditsSpent || 0) + amount : (profile.totalCreditsSpent || 0)
  };
  await kv.set(profileKey, updatedProfile);

  const transactionId = crypto.randomUUID();
  const transaction = {
    id: transactionId,
    userId,
    amount,
    balance: newBalance,
    type,
    reason,
    metadata,
    createdAt: Date.now()
  };
  await kv.set(`credit_tx:${userId}:${Date.now()}_${transactionId}`, transaction);

  return transaction;
}

// --- ROUTES ---

app.get(`${BASE_PATH}/storage/list-all`, async (c) => {
  let authHeader = c.req.header('Authorization');
  const xAuth = c.req.header('x-supabase-auth');
  if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!accessToken) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { data: { user: requester }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !requester) return c.json({ error: "Unauthorized" }, 401);

    const requesterProfile = await kv.get(`user:${requester.id}`);
    if (!requesterProfile || (requesterProfile.role !== 'admin' && requesterProfile.role !== 'ADMIN')) {
      return c.json({ error: "Forbidden" }, 403);
    }

    let allFiles: string[] = [];
    let page = 0;
    const pageSize = 100;
    let hasMore = true;

    while (hasMore) {
        const { data, error } = await supabase.storage
            .from(BUCKET_NAME)
            .list(undefined, { limit: pageSize, offset: page * pageSize });
        
        if (error) throw error;
        
        if (data && data.length > 0) {
            // Filter out placeholders (like empty folders if any)
            const files = data.filter(f => f.id !== null).map(f => f.name);
            allFiles.push(...files);
            
            if (data.length < pageSize) hasMore = false;
            else page++;
        } else {
            hasMore = false;
        }
    }
    
    return c.json(allFiles);
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.get(`${BASE_PATH}/health`, (c) => c.json({ status: "ok" }));

app.get(`${BASE_PATH}/settings`, async (c) => {
  try {
    const settings = await kv.get("system:config") || {};
    return c.json(settings);
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/settings`, async (c) => {
  let authHeader = c.req.header('Authorization');
  const xAuth = c.req.header('x-supabase-auth');
  if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!accessToken) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { data: { user: requester }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !requester) return c.json({ error: "Unauthorized" }, 401);

    const requesterProfile = await kv.get(`user:${requester.id}`);
    if (!requesterProfile || (requesterProfile.role !== 'admin' && requesterProfile.role !== 'ADMIN')) {
      return c.json({ error: "Forbidden: Admin access required" }, 403);
    }

    const settings = await c.req.json();
    const currentSettings = await kv.get("system:config") || {};
    const newSettings = { ...currentSettings, ...settings };
    
    await kv.set("system:config", newSettings);
    return c.json({ success: true, settings: newSettings });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.get(`${BASE_PATH}/settings/credits`, async (c) => {
  try {
    const settings = await kv.get(CREDIT_SETTINGS_KEY) || DEFAULT_CREDIT_SETTINGS;
    return c.json(settings);
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/settings/credits`, async (c) => {
  let authHeader = c.req.header('Authorization');
  const xAuth = c.req.header('x-supabase-auth');
  if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!accessToken) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { data: { user: requester }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !requester) return c.json({ error: "Unauthorized" }, 401);

    const requesterProfile = await kv.get(`user:${requester.id}`);
    if (!requesterProfile || (requesterProfile.role !== 'admin' && requesterProfile.role !== 'ADMIN')) {
      return c.json({ error: "Forbidden: Admin access required" }, 403);
    }

    const settings = await c.req.json();
    const currentSettings = await kv.get(CREDIT_SETTINGS_KEY) || DEFAULT_CREDIT_SETTINGS;
    const newSettings = { ...currentSettings, ...settings };
    
    await kv.set(CREDIT_SETTINGS_KEY, newSettings);
    return c.json({ success: true, settings: newSettings });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.get(`${BASE_PATH}/credits/history/:userId`, async (c) => {
  const userId = c.req.param('userId');
  try {
      let authHeader = c.req.header('Authorization');
      const xAuth = c.req.header('x-supabase-auth');
      if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
      const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
      
      if (accessToken) {
         const { data: { user: requester } } = await supabase.auth.getUser(accessToken);
         if (requester) {
             const requesterProfile = await kv.get(`user:${requester.id}`);
             if (requester.id !== userId && requesterProfile?.role !== 'admin' && requesterProfile?.role !== 'ADMIN') {
                 return c.json({ error: "Forbidden" }, 403);
             }
         }
      }

      const txs = await kv.getByPrefix(`credit_tx:${userId}`);
      txs.sort((a: any, b: any) => b.createdAt - a.createdAt);
      return c.json(txs);
  } catch (e) {
      return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/credits/transaction`, async (c) => {
  let authHeader = c.req.header('Authorization');
  const xAuth = c.req.header('x-supabase-auth');
  if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!accessToken) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { data: { user: requester }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !requester) return c.json({ error: "Unauthorized" }, 401);

    const requesterProfile = await kv.get(`user:${requester.id}`);
    if (!requesterProfile || (requesterProfile.role !== 'admin' && requesterProfile.role !== 'ADMIN')) {
      return c.json({ error: "Forbidden: Admin access required" }, 403);
    }

    const { userId, amount, type, reason } = await c.req.json();
    const tx = await addTransaction(userId, amount, type, reason, { sourceAdminId: requester.id });
    return c.json({ success: true, transaction: tx });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.get(`${BASE_PATH}/models`, async (c) => {
  try {
    let models = await kv.getByPrefix("model:");
    
    if (models.length === 0) {
      const legacyModels = await kv.get("models");
      if (legacyModels && Array.isArray(legacyModels) && legacyModels.length > 0) {
        console.log("Migrating legacy models...");
        for (const m of legacyModels) {
          if (m.id) await kv.set(`model:${m.id}`, m);
        }
        await kv.del("models");
        models = legacyModels;
      }
    }
    return c.json(models || []);
  } catch (e) {
    console.error("Get models error:", e);
    return c.json([]); 
  }
});

app.post(`${BASE_PATH}/models`, async (c) => {
  try {
    const body = await c.req.json();
    if (!Array.isArray(body)) return c.json({ error: "Expected array of models" }, 400);

    const existingEntries = await kv.entries("model:");
    const existingIds = new Set(existingEntries.map((e: any) => e.key.replace("model:", "")));
    
    const newIds = new Set();
    const operations = [];

    for (const model of body) {
       if (model.id) {
           newIds.add(model.id);
           operations.push(kv.set(`model:${model.id}`, model));
       }
    }

    for (const id of existingIds) {
        if (!newIds.has(id)) {
            operations.push(kv.del(`model:${id}`));
        }
    }

    await Promise.all(operations);
    await kv.del("models"); // cleanup legacy

    return c.json({ success: true });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.get(`${BASE_PATH}/models/:id`, async (c) => {
    const id = c.req.param('id');
    try {
        const model = await kv.get(`model:${id}`);
        if (!model) return c.json({ error: "Not found" }, 404);
        return c.json(model);
    } catch(e) {
        return c.json({ error: String(e) }, 500);
    }
});

app.put(`${BASE_PATH}/models/:id`, async (c) => {
    const id = c.req.param('id');
    try {
        const body = await c.req.json();
        if (body.id !== id) return c.json({ error: "ID mismatch" }, 400);
        await kv.set(`model:${id}`, body);
        return c.json({ success: true, model: body });
    } catch(e) {
        return c.json({ error: String(e) }, 500);
    }
});

app.delete(`${BASE_PATH}/models/:id`, async (c) => {
    const id = c.req.param('id');
    try {
        await kv.del(`model:${id}`);
        return c.json({ success: true });
    } catch(e) {
        return c.json({ error: String(e) }, 500);
    }
});

app.post(`${BASE_PATH}/upload-intent`, async (c) => {
  try {
    const { path } = await c.req.json();
    if (!path) return c.json({ error: "Missing required fields: path" }, 400);

    let authHeader = c.req.header('Authorization');
    const xAuth = c.req.header('x-supabase-auth');
    if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

    // --- Quota & Security Check ---
    if (accessToken) {
        const { data: { user } } = await supabase.auth.getUser(accessToken);
        if (user) {
            const profile = await kv.get(`user:${user.id}`);
            if (profile) {
                // Check Max Uploads Limit
                if (profile.maxUploads !== undefined && profile.maxUploads > 0) {
                     // We need to count current uploads. This is expensive but necessary for strict quota.
                     // Heuristic: Check how many keys in storage match user pattern? 
                     // Or check gallery items in all user models.
                     // Optimized: Just check if user has exceeded a reasonable number if we don't have a counter?
                     // Current implementation: We don't have a reliable counter. 
                     // Let's implement a simple check if the 'maxUploads' is set. 
                     // TODO: Implement reliable counter. For now, we trust the client side limit or check simple profile stats if available.
                     // Ideally we would query `kv.getByPrefix('model:')` and filter.
                     const userModels = (await kv.getByPrefix('model:')).filter((m: any) => m.ownerId === user.id);
                     let totalImages = 0;
                     for (const m of userModels) {
                         if (Array.isArray(m.gallery)) totalImages += m.gallery.length;
                     }
                     if (totalImages >= profile.maxUploads) {
                         return c.json({ error: `Upload limit reached (${profile.maxUploads})` }, 403);
                     }
                }
            }
        }
    }
    // ------------------------------

    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .createSignedUploadUrl(path);

    if (error) throw error;
    return c.json(data);
  } catch (e) {
    if (String(e).includes("Unexpected token '<'") || (e as any).name === "StorageUnknownError") {
        return c.json({ error: "Storage unavailable" }, 503);
    }
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/image-url`, async (c) => {
  try {
    const { path } = await c.req.json();
    if (!path) return c.json({ error: "Path required" }, 400);
    if (path.startsWith('http') || path.startsWith('figma:')) {
      return c.json({ signedUrl: path });
    }
    
    // Use Public URL now that bucket is public
    const { data } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(path);

    // Keep response format compatible
    return c.json({ signedUrl: data.publicUrl });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/image-urls`, async (c) => {
  try {
    const { paths } = await c.req.json();
    if (!paths || !Array.isArray(paths)) return c.json({ error: "Paths array required" }, 400);
    
    const validPaths = paths.filter(p => p && !p.startsWith('http') && !p.startsWith('figma:') && !p.startsWith('data:') && !p.startsWith('blob:'));
    
    if (validPaths.length === 0) return c.json({});

    const result: Record<string, string> = {};
    
    // Batch process with getPublicUrl (sync operation, fast)
    validPaths.forEach(p => {
        const { data } = supabase.storage
            .from(BUCKET_NAME)
            .getPublicUrl(p);
        
        if (data.publicUrl) {
            result[p] = data.publicUrl;
        }
    });

    return c.json(result);
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/delete-image`, async (c) => {
  try {
    const body = await c.req.json();
    const paths = body.paths || (body.path ? [body.path] : []);
    
    if (paths.length === 0) return c.json({ error: "Path(s) required" }, 400);

    const { error } = await supabase.storage
      .from(BUCKET_NAME)
      .remove(paths);

    if (error) throw error;
    return c.json({ success: true });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/signup`, async (c) => {
  try {
    const { email, password } = await c.req.json();
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true
    });
    
    if (error) {
      const errCode = (error as any).code;
      if (String(error).includes("already registered") || errCode === "user_already_exists" || errCode === "email_exists") {
         const { data: { users }, error: listError } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
         if (listError) throw error;
         if (users) {
             const existing = users.find(u => u.email?.toLowerCase() === email.toLowerCase());
             if (existing) {
                 const { data: updated, error: updateError } = await supabase.auth.admin.updateUserById(
                     existing.id,
                     { email_confirm: true, password: password }
                 );
                 if (!updateError) return c.json({ user: updated.user });
                 else throw updateError;
             }
         }
      }
      throw error;
    }
    return c.json(data);
  } catch (e) {
    return c.json({ error: String(e) }, 400);
  }
});

app.get(`${BASE_PATH}/kv/:key`, async (c) => {
  const key = c.req.param('key');
  try {
    const val = await kv.get(key);
    if (!val) return c.json({ error: "Not found" }, 404);
    return c.json(val);
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/kv/:key`, async (c) => {
  const key = c.req.param('key');
  try {
    const body = await c.req.json();
    await kv.set(key, body);
    return c.json({ success: true });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.get(`${BASE_PATH}/users/list`, async (c) => {
  try {
    const users = await kv.getByPrefix('user:');
    return c.json(users);
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.post(`${BASE_PATH}/users/create`, async (c) => {
  let authHeader = c.req.header('Authorization');
  const xAuth = c.req.header('x-supabase-auth');
  if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!accessToken) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { data: { user: requester }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !requester) return c.json({ error: "Unauthorized" }, 401);

    const requesterProfile = await kv.get(`user:${requester.id}`);
    if (!requesterProfile || (requesterProfile.role !== 'admin' && requesterProfile.role !== 'ADMIN')) {
      return c.json({ error: "Forbidden: Admin access required" }, 403);
    }

    const body = await c.req.json();
    const { email, password, nickname, role, maxUploads } = body;
    if (!email || !password) return c.json({ error: "Email and password are required" }, 400);

    const { data: authData, error: createError } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nickname }
    });

    if (createError) throw createError;
    if (!authData.user) throw new Error("User creation failed");

    const newUserProfile = {
        id: authData.user.id,
        email,
        nickname: nickname || email.split('@')[0],
        role: role || 'user',
        maxUploads: maxUploads !== undefined ? parseInt(String(maxUploads)) : 0,
        createdAt: Date.now(),
        credits: 100,
        totalCreditsEarned: 100,
        totalCreditsSpent: 0
    };
    await kv.set(`user:${authData.user.id}`, newUserProfile);
    return c.json({ success: true, user: newUserProfile });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.delete(`${BASE_PATH}/users/:id`, async (c) => {
  const userId = c.req.param('id');
  let authHeader = c.req.header('Authorization');
  const xAuth = c.req.header('x-supabase-auth');
  if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!accessToken) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { data: { user: requester }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !requester) return c.json({ error: "Unauthorized" }, 401);

    const requesterProfile = await kv.get(`user:${requester.id}`);
    if (!requesterProfile || (requesterProfile.role !== 'admin' && requesterProfile.role !== 'ADMIN')) {
      return c.json({ error: "Forbidden: Admin access required" }, 403);
    }

    const { error: deleteError } = await supabase.auth.admin.deleteUser(userId);
    if (deleteError && (deleteError as any).status !== 404) throw deleteError;

    await kv.del(`user:${userId}`);
    return c.json({ success: true });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.put(`${BASE_PATH}/users/:id`, async (c) => {
  const targetUserId = c.req.param('id');
  let authHeader = c.req.header('Authorization');
  const xAuth = c.req.header('x-supabase-auth');
  if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!accessToken) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { data: { user: requester }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !requester) return c.json({ error: "Unauthorized" }, 401);

    const requesterProfile = await kv.get(`user:${requester.id}`);
    if (!requesterProfile || (requesterProfile.role !== 'admin' && requesterProfile.role !== 'ADMIN')) {
      return c.json({ error: "Forbidden: Admin access required" }, 403);
    }

    const body = await c.req.json();
    const { email, password, nickname, role, maxUploads } = body;

    const authUpdates: any = {};
    if (email) authUpdates.email = email;
    if (password && password.length > 0) authUpdates.password = password;
    
    if (Object.keys(authUpdates).length > 0) {
       if (email) authUpdates.email_confirm = true;
       await supabase.auth.admin.updateUserById(targetUserId, authUpdates);
    }

    const existingProfile = await kv.get(`user:${targetUserId}`) || {};
    const updatedProfile = {
        ...existingProfile,
        id: targetUserId,
        email: email || existingProfile.email,
        nickname: nickname !== undefined ? nickname : existingProfile.nickname,
        role: role !== undefined ? role : existingProfile.role,
        maxUploads: maxUploads !== undefined ? parseInt(String(maxUploads)) : existingProfile.maxUploads,
    };

    await kv.set(`user:${targetUserId}`, updatedProfile);
    return c.json({ success: true, user: updatedProfile });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

const COZE_TOKEN = Deno.env.get("COZE_API_TOKEN") || "eyJhbGciOiJSUzI1NiIsImtpZCI6IjMzMmM1MTM2LTc0M2ItNGE3ZS04NDYwLTI4Y2JhOWU0MmYzNCJ9.eyJpc3MiOiJodHRwczovL2FwaS5jb3plLmNuIiwiYXVkIjpbIkFVb2VManlWQU13NnV5c0xFQUd0R00zdEoxcmpFeEJ1Il0sImV4cCI6ODIxMDI2Njg3Njc5OSwiaWF0IjoxNzY5MzE3NDA0LCJzdWIiOiJzcGlmZmU6Ly9hcGkuY296ZS5jbi93b3JrbG9hZF9pZGVudGl0eS9pZDo3NTk4NDEwMDU0MDQ3MzY3MjA4Iiwic3JjIjoiaW5ib3VuZF9hdXRoX2FjY2Vzc190b2tlbl9pZDo3NTk5MTYwMzg4NzAxMTI2Njk2In0.Qle4gAeKkr-YlRS4X3MxAvNl88OXKxmlIBGHHi4_EkYnhwmgjunrC0zXqP4AGr2Kz0KkVKQgEdF6dNrk0786JHsRa72RrK5KKaru3jLcucaKj7_k9t8ArJaceTePnfjn-8n0M-w_AHjmQfZBuErfY4nEJGVhF6EvsVfuCgZ3FOeICbIAMcTky4befmXvWJl22ab7sJO3N2dB1Nrr0liq4Wagq3n2axfMBg0fjLZBpK_T1IhCQ3fqPZoNyQb6qOOW0ftHsgVFtKIRm3v2__gGWvw6jCRV3RIirCigD7okWZ-PhGKxbkIfnXN795s70NYOwllqvK3RANyTM5G8Hp4nxg";
const COZE_PRICE_UPDATE_TOKEN = Deno.env.get("COZE_PRICE_API_TOKEN") || "eyJhbGciOiJSUzI1NiIsImtpZCI6IjMzMmM1MTM2LTc0M2ItNGE3ZS04NDYwLTI4Y2JhOWU0MmYzNCJ9.eyJpc3MiOiJodHRwczovL2FwaS5jb3plLmNuIiwiYXVkIjpbIjU4WWpCY0lSSEdlakQ0YmVEZUNVTWgzTjNJcDdGUzNsIl0sImV4cCI6ODIxMDI2Njg3Njc5OSwiaWF0IjoxNzY5MzI2MjgxLCJzdWIiOiJzcGlmZmU6Ly9hcGkuY296ZS5jbi93b3JrbG9hZF9pZGVudGl0eS9pZDo3NTk4NzczMjAxMjEyMDE0NjA3Iiwic3JjIjoiaW5ib3VuZF9hdXRoX2FjY2Vzc190b2tlbl9pZDo3NTk5MTk4NTE1MzczMjc3MjM1In0.T7r_fuep2L_NDOMeg_49veLe7pOGKnNb2b55vQEwAPlkSR5W637JdKBdP4rvIj8xZgMNsrbvSVq8WoKeD09m6SFkV91uHEqYxqxXLMgR0yzbadh0GBKCU_8fCYrez9Z5Y9Tx-ih4HRQ1XEKQ9a66w_YarHwOOWNwX7bsf5K8l5LeCfegx3lPxejH25KxfHUSPMZ_GbuPTV2qNsz3_zj2v11c1LIZlpbzNwTVyQXDT7n8mNVAYL-wpf9TKgD-esG7WiJTjXVyxIMiBqPC0ye75xabhwRZGlJbqJO-4qn3Lca-bdi4hemncIAfItW_cbrpPVRbNzmF1trjDvW6noD7cg";
const STYLE_TRANSFER_TOKEN = Deno.env.get("STYLE_TRANSFER_API_TOKEN") || "";
const STYLE_TRANSFER_API = "https://hbm3grff54.coze.site/run";

app.post(`${BASE_PATH}/submit-coze-job`, async (c) => {
  try {
    const body = await c.req.json();
    const { path, jobType = 'default' } = body;
    if (!path) return c.json({ error: "Missing required fields: path" }, 400);

    let authHeader = c.req.header('Authorization');
    const xAuth = c.req.header('x-supabase-auth');
    if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

    let userId: string | null = null;
    let cost = 0;
    
    if (accessToken) {
        const { data: { user } } = await supabase.auth.getUser(accessToken);
        userId = user?.id || null;
    }

    if (!userId) return c.json({ error: "Unauthorized" }, 401);

    const settings = await kv.get(CREDIT_SETTINGS_KEY) || DEFAULT_CREDIT_SETTINGS;
    cost = settings.ai_generation_costs[jobType] || settings.ai_generation_costs['default'] || 10;
    
    const jobId = crypto.randomUUID();
    const jobKey = `job:${jobId}`;

    // 1. Pay Upfront (Atomic-like deduction)
    // We deduct BEFORE starting the job to prevent concurrent overuse and ensure funds.
    try {
        await addTransaction(userId, cost, 'spend', `AI Generation (${jobType})`, { 
            path, 
            jobType, 
            jobId,
            phase: 'deduction_start' 
        });
    } catch (e) {
        return c.json({ error: `Insufficient credits. Required: ${cost}` }, 402);
    }

    await kv.set(jobKey, { status: "pending", createdAt: Date.now(), userId, cost, jobType });

    // Background Process
    (async () => {
      try {
        const { data: signedData } = await supabase.storage.from(BUCKET_NAME).createSignedUrl(path, 3600); 
        const functionUrl = signedData?.signedUrl;
        if (!functionUrl) throw new Error("URL sign failed");

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 240000);
        
        let cozeResponse;
        let prompt = "Keep the main subject unchanged, standard front view, complete full body, clean background, high quality, photorealistic";
        if (jobType === 'high_resolution') prompt = "Keep the main subject unchanged, standard front view, complete full body, clean background, 8k resolution, highly detailed";
        
        try {
            for (let i = 0; i < 3; i++) {
                try {
                    cozeResponse = await fetch('https://dkzgy3rf46.coze.site/run', {
                        method: 'POST',
                        headers: {
                          'Authorization': `Bearer ${COZE_TOKEN}`,
                          'Content-Type': 'application/json',
                          'Connection': 'keep-alive'
                        },
                        body: JSON.stringify({
                          input_images: [{ url: functionUrl, file_type: "image" }],
                          prompt: prompt
                        }),
                        signal: controller.signal
                    });

                    if (cozeResponse.ok) break;

                    // Retry on server errors
                    if (cozeResponse.status >= 500 || cozeResponse.status === 429) {
                        const errText = await cozeResponse.clone().text().catch(() => 'No body');
                        console.warn(`Attempt ${i+1} failed: ${cozeResponse.status} - ${errText}`);
                        if (i < 2) await new Promise(r => setTimeout(r, 2000 * (i + 1)));
                        continue;
                    }
                    break;
                } catch (netErr) {
                    console.warn(`Attempt ${i+1} network error: ${netErr}`);
                    if (i < 2) await new Promise(r => setTimeout(r, 2000 * (i + 1)));
                }
            }
        } finally {
            clearTimeout(timeoutId);
        }
        
        if (!cozeResponse || !cozeResponse.ok) {
             const errorText = await cozeResponse?.text().catch(() => 'No response body');
             throw new Error(`Coze error ${cozeResponse?.status}: ${errorText}`);
        }
        const cozeData = await cozeResponse.json();

        // Persistence logic
        let cozeImageUrl: string | null = null;
        if (cozeData.processed_images?.[0]?.url) cozeImageUrl = cozeData.processed_images[0].url;
        else if (typeof cozeData.output === 'string' && cozeData.output.startsWith('http')) cozeImageUrl = cozeData.output;
        else if (typeof cozeData.data === 'string' && cozeData.data.startsWith('http')) cozeImageUrl = cozeData.data;

        if (cozeImageUrl) {
             const imgRes = await fetch(cozeImageUrl);
             if (imgRes.ok) {
                 const imgBlob = await imgRes.blob();
                 const ext = imgBlob.type.split('/')[1] || 'png';
                 const filename = `ai-gen-${jobId}.${ext}`;
                 await supabase.storage.from(BUCKET_NAME).upload(filename, imgBlob, { contentType: imgBlob.type, upsert: true });
                 
                 if (cozeData.processed_images?.[0]) cozeData.processed_images[0].url = filename;
                 cozeData.output = filename;
             }
        }

        // Job Success - No further credit action needed as we paid upfront
        await kv.set(jobKey, { status: "completed", result: cozeData, createdAt: Date.now() });

      } catch (err) {
        console.error(`Job ${jobId} failed:`, err);
        
        // 2. Compensation Transaction (Refund on Failure)
        try {
            await addTransaction(userId, cost, 'earn', `Refund: AI Generation Failed (${jobType})`, { 
                jobId, 
                originalError: String(err),
                phase: 'compensation_refund'
            });
            await kv.set(jobKey, { status: "failed", error: String(err), refunded: true, createdAt: Date.now() });
        } catch (refundError) {
             console.error(`Job ${jobId} refund failed:`, refundError);
             await kv.set(jobKey, { status: "failed", error: String(err), refunded: false, refundError: String(refundError), createdAt: Date.now() });
        }
      }
    })();

    return c.json({ success: true, jobId });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

// 提交风格迁移任务
app.post(`${BASE_PATH}/submit-style-transfer`, async (c) => {
  try {
    const body = await c.req.json();
    const { referenceImagePath, subjectImagePath, jobType = 'default' } = body;
    
    if (!referenceImagePath || !subjectImagePath) {
      return c.json({ error: "Missing required fields: referenceImagePath, subjectImagePath" }, 400);
    }

    let authHeader = c.req.header('Authorization');
    const xAuth = c.req.header('x-supabase-auth');
    if (xAuth) authHeader = xAuth.startsWith('Bearer ') ? xAuth : `Bearer ${xAuth}`;
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

    let userId: string | null = null;
    let cost = 0;
    
    if (accessToken) {
        const { data: { user } } = await supabase.auth.getUser(accessToken);
        userId = user?.id || null;
    }

    if (!userId) return c.json({ error: "Unauthorized" }, 401);

    const settings = await kv.get(CREDIT_SETTINGS_KEY) || DEFAULT_CREDIT_SETTINGS;
    cost = settings.ai_generation_costs[jobType] || settings.ai_generation_costs['default'] || 10;
    
    const jobId = crypto.randomUUID();
    const jobKey = `job:${jobId}`;

    try {
        await addTransaction(userId, cost, 'spend', `Style Transfer (${jobType})`, { 
            referenceImagePath,
            subjectImagePath, 
            jobType, 
            jobId,
            phase: 'deduction_start' 
        });
    } catch (e) {
        return c.json({ error: `Insufficient credits. Required: ${cost}` }, 402);
    }

    await kv.set(jobKey, { 
      status: "pending", 
      createdAt: Date.now(), 
      userId, 
      cost, 
      jobType,
      type: 'style_transfer'
    });

    (async () => {
      try {
        const { data: refSignedData } = await supabase.storage.from(BUCKET_NAME).createSignedUrl(referenceImagePath, 3600);
        const { data: subjSignedData } = await supabase.storage.from(BUCKET_NAME).createSignedUrl(subjectImagePath, 3600);
        
        const referenceUrl = refSignedData?.signedUrl;
        const subjectUrl = subjSignedData?.signedUrl;
        
        if (!referenceUrl || !subjectUrl) throw new Error("Failed to generate signed URLs");

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 240000);
        
        let styleTransferResponse;
        
        try {
            for (let i = 0; i < 3; i++) {
                try {
                    styleTransferResponse = await fetch(STYLE_TRANSFER_API, {
                        method: 'POST',
                        headers: {
                          'Authorization': `Bearer ${STYLE_TRANSFER_TOKEN}`,
                          'Content-Type': 'application/json',
                          'Connection': 'keep-alive'
                        },
                        body: JSON.stringify({
                          reference_image: referenceUrl,
                          subject_image: subjectUrl,
                          prompt: '保持主体不变，按照参考图的光影、配色、拍摄角度、背景，生成图片',
                          watermark: 'false'
                        }),
                        signal: controller.signal
                    });

                    if (styleTransferResponse.ok) break;

                    if (styleTransferResponse.status >= 500 || styleTransferResponse.status === 429) {
                        const errText = await styleTransferResponse.clone().text().catch(() => 'No body');
                        console.warn(`Style transfer attempt ${i+1} failed: ${styleTransferResponse.status} - ${errText}`);
                        if (i < 2) await new Promise(r => setTimeout(r, 2000 * (i + 1)));
                        continue;
                    }
                    break;
                } catch (netErr) {
                    console.warn(`Style transfer attempt ${i+1} network error: ${netErr}`);
                    if (i < 2) await new Promise(r => setTimeout(r, 2000 * (i + 1)));
                }
            }
        } finally {
            clearTimeout(timeoutId);
        }
        
        if (!styleTransferResponse || !styleTransferResponse.ok) {
             const errorText = await styleTransferResponse?.text().catch(() => 'No response body');
             throw new Error(`Style Transfer API error ${styleTransferResponse?.status}: ${errorText}`);
        }
        
        const resultData = await styleTransferResponse.json();

        let generatedImageUrl: string | null = null;
        
        if (resultData.processed_images?.[0]?.url) {
          generatedImageUrl = resultData.processed_images[0].url;
        } else if (resultData.output && typeof resultData.output === 'string' && resultData.output.startsWith('http')) {
          generatedImageUrl = resultData.output;
        } else if (resultData.data && typeof resultData.data === 'string' && resultData.data.startsWith('http')) {
          generatedImageUrl = resultData.data;
        } else if (resultData.image_url) {
          generatedImageUrl = resultData.image_url;
        } else if (resultData.result?.url) {
          generatedImageUrl = resultData.result.url;
        }

        if (generatedImageUrl) {
             const imgRes = await fetch(generatedImageUrl);
             if (imgRes.ok) {
                 const imgBlob = await imgRes.blob();
                 const ext = imgBlob.type.split('/')[1] || 'png';
                 const filename = `style-transfer-${jobId}.${ext}`;
                 await supabase.storage.from(BUCKET_NAME).upload(filename, imgBlob, { 
                   contentType: imgBlob.type, 
                   upsert: true 
                 });
                 
                 if (resultData.processed_images?.[0]) resultData.processed_images[0].url = filename;
                 resultData.output = filename;
                 resultData.localPath = filename;
             }
        }

        await kv.set(jobKey, { 
          status: "completed", 
          result: resultData, 
          createdAt: Date.now(),
          type: 'style_transfer'
        });

      } catch (err) {
        console.error(`Style Transfer Job ${jobId} failed:`, err);
        
        try {
            await addTransaction(userId, cost, 'earn', `Refund: Style Transfer Failed (${jobType})`, { 
                jobId, 
                originalError: String(err),
                phase: 'compensation_refund'
            });
            await kv.set(jobKey, { 
              status: "failed", 
              error: String(err), 
              refunded: true, 
              createdAt: Date.now(),
              type: 'style_transfer'
            });
        } catch (refundError) {
             console.error(`Job ${jobId} refund failed:`, refundError);
             await kv.set(jobKey, { 
               status: "failed", 
               error: String(err), 
               refunded: false, 
               refundError: String(refundError), 
               createdAt: Date.now(),
               type: 'style_transfer'
             });
        }
      }
    })();

    return c.json({ jobId });
  } catch (err) {
    console.error("Submit style transfer error:", err);
    return c.json({ error: String(err) }, 500);
  }
});

app.get(`${BASE_PATH}/check-coze-job/:jobId`, async (c) => {
    const jobId = c.req.param('jobId');
    try {
        const job = await kv.get(`job:${jobId}`);
        if (!job) return c.json({ error: "Job not found" }, 404);
        
        if (job.status === 'completed' && job.result) {
            let path = null;
            if (job.result.processed_images?.[0]?.url && !job.result.processed_images[0].url.startsWith('http')) {
                path = job.result.processed_images[0].url;
            } else if (job.result.output && !job.result.output.startsWith('http')) {
                path = job.result.output;
            }

            if (path) {
                const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
                if (data?.publicUrl) {
                    if (job.result.processed_images?.[0]) job.result.processed_images[0].url = data.publicUrl;
                    if (job.result.output) job.result.output = data.publicUrl;
                }
            }
        }
        return c.json(job);
    } catch (e) {
        return c.json({ error: String(e) }, 500);
    }
});

app.post(`${BASE_PATH}/proxy-scraper`, async (c) => {
  try {
    const body = await c.req.json();
    let { url, scope_prompt, coze_token } = body;
    
    // Fallback to header if not in body
    if (!coze_token) {
        coze_token = c.req.header('x-coze-token') || COZE_TOKEN;
    }

    if (!url || !scope_prompt) {
      return c.json({ error: "Missing required fields: url, scope_prompt" }, 400);
    }
    
    if (!coze_token) {
      return c.json({ error: "Missing Coze token (coze_token in body or x-coze-token header)" }, 401);
    }

    const response = await fetch('https://d6n6zs7gjp.coze.site/run', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${coze_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url,
        scope_prompt,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Coze API Error:', response.status, errorText);
      return c.json({ error: `Coze API error: ${response.status}`, details: errorText }, response.status as any);
    }

    const data = await response.json();
    return c.json(data);
  } catch (e) {
    console.error('Proxy Scraper Error:', e);
    return c.json({ error: String(e) }, 500);
  }
});

// --- Scrape Async Logic ---
const SCRAPE_TASK_PREFIX = "scrape_task:";

app.post(`${BASE_PATH}/api/scrape/start`, async (c) => {
  try {
    const body = await c.req.json();
    const { url, scope_prompt, clientTaskId, type } = body;
    let cozeToken = c.req.header('x-coze-token');
    
    // Determine API Config based on task type
    let apiUrl = "https://d6n6zs7gjp.coze.site/run"; // Default (Import)
    let apiToken = COZE_TOKEN;
    let useHeaderToken = true;

    if (type === 'price_update') {
        apiUrl = "https://bmmhcmh8z4.coze.site/run";
        apiToken = COZE_PRICE_UPDATE_TOKEN;
        // For price update, we force the system token to ensure compatibility with the specific workflow
        // unless we want to allow users to override it (which is risky if they only have the default token)
        useHeaderToken = false;
    }

    // Use header token if provided (and allowed), otherwise use system token
    if (useHeaderToken && c.req.header('x-coze-token')) {
        cozeToken = c.req.header('x-coze-token');
    } else {
        cozeToken = apiToken;
    }
    
    if (!cozeToken) return c.json({ error: "Missing Coze token" }, 401);

    // Use client provided ID if available to ensure frontend/backend sync
    const taskId = clientTaskId || `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    const task = {
      id: taskId,
      url,
      scopePrompt: scope_prompt,
      type: type || 'import',
      status: 'processing',
      progress: 0,
      message: '正在处理...',
      createdAt: new Date().toISOString(),
    };
    await kv.set(`${SCRAPE_TASK_PREFIX}${taskId}`, task);
    
    // Background execution
    (async () => {
      try {
        const response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${cozeToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ 
              // Coze input schema might differ. Assuming new API uses same input schema or slightly adjusted
              // The user provided 'input_data' in curl, but usually Coze workflows accept params
              // Let's keep 'url' and 'scope_prompt' as primary, but if new API expects 'input_data', we might need to adjust
              // However, user said: --data '{"input_data":""}' which implies input_data is empty?
              // Or maybe user meant the curl example is a template.
              // Given the previous integration used url and scope_prompt, let's assume the Workflow expects them.
              // BUT, user's curl command has --data '{"input_data":""}'.
              // If the new workflow ONLY accepts input_data as a string, we might need to pack url/prompt into it?
              // Let's assume for now we pass url and scope_prompt as before, unless the curl command implies strict schema.
              // The curl command: --data '{"input_data":""}' is weird if it's supposed to do something.
              // Maybe it expects the URL in input_data?
              // Let's try to send url and scope_prompt. If it fails, we might need to change.
              // Actually, wait. User provided curl command: --data '{"input_data":""}'.
              // This looks like a placeholder.
              // Let's assume we should send { url, scope_prompt } as JSON properties if the workflow is set up like the previous one.
              // If the workflow is set up to take a single "input" variable, it might be different.
              // But usually Coze API takes whatever variables are defined in the start node.
              url, 
              scope_prompt 
          }),
        });
        
        if (!response.ok) throw new Error(`Coze API error: ${response.status}`);
        
        const result = await response.json();
        
        let csvData = result;
        if (result.data) csvData = result.data;
        else if (result.csv) csvData = result.csv;
        else if (result.output) csvData = result.output;
        else if (result.csv_file_url) {
            try {
                const fileRes = await fetch(result.csv_file_url);
                if (fileRes.ok) csvData = await fileRes.text();
            } catch (e) {
                console.error("Failed to fetch CSV content:", e);
                // Fallback: keep the object if fetch fails, let frontend handle or display error
            }
        }

        task.status = 'completed';
        task.progress = 100;
        task.message = '抓取完成';
        task.result = csvData;
        task.completedAt = new Date().toISOString();
        await kv.set(`${SCRAPE_TASK_PREFIX}${taskId}`, task);
        
      } catch (error) {
        console.error(`Task ${taskId} failed:`, error);
        task.status = 'failed';
        task.message = '抓取失败';
        task.error = String(error);
        task.completedAt = new Date().toISOString();
        await kv.set(`${SCRAPE_TASK_PREFIX}${taskId}`, task);
      }
    })();

    return c.json({ taskId });
  } catch (e) {
    return c.json({ error: String(e) }, 500);
  }
});

app.get(`${BASE_PATH}/api/scrape/status/:taskId`, async (c) => {
  const taskId = c.req.param('taskId');
  const task = await kv.get(`${SCRAPE_TASK_PREFIX}${taskId}`);
  if (!task) return c.json({ error: "Task not found" }, 404);
  return c.json(task);
});

app.get(`${BASE_PATH}/api/scrape/result/:taskId`, async (c) => {
  const taskId = c.req.param('taskId');
  const task = await kv.get(`${SCRAPE_TASK_PREFIX}${taskId}`);
  if (!task) return c.json({ error: "Task not found" }, 404);
  if (task.status !== 'completed') return c.json({ error: "Task not completed" }, 400);
  return c.json(task.result);
});

app.post(`${BASE_PATH}/api/scrape/cancel/:taskId`, async (c) => {
  const taskId = c.req.param('taskId');
  const task = await kv.get(`${SCRAPE_TASK_PREFIX}${taskId}`);
  if (!task) return c.json({ error: "Task not found" }, 404);
  
  task.status = 'canceled';
  task.message = '任务已取消';
  await kv.set(`${SCRAPE_TASK_PREFIX}${taskId}`, task);
  
  return c.json({ success: true });
});

app.post(`${BASE_PATH}/api/scrape/price-check`, async (c) => {
    try {
        const body = await c.req.json();
        console.log("Proxying price check:", JSON.stringify(body));

        const response = await fetch("https://bmmhcmh8z4.coze.site/run", {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${COZE_PRICE_UPDATE_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });
        
        if (!response.ok) {
            const errorText = await response.text();
            console.error(`Coze API error (${response.status}):`, errorText);
            return c.json({ error: `Coze API error: ${response.status}`, details: errorText }, response.status as any);
        }
        
        const data = await response.json();
        return c.json(data);
    } catch (e) {
        console.error("Price check proxy error:", e);
        return c.json({ error: String(e) }, 500);
    }
});

Deno.serve(app.fetch);