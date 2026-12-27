import { fromJson, toJson, userFromRow } from '../db.js';
import { query, transaction } from '../mysql.js';

const uniq = (list) => [...new Set((Array.isArray(list) ? list : []).filter(Boolean))];

/**
 * 把 fromUserId（当前登录的手机号新账号）合并进 toUserId（原邮箱老账号）：
 * 老账号保留 id、邮箱、昵称/头像，接收手机号与手机号账号期间产生的全部数据；
 * 最后删除手机号临时账号及其会话。整个过程在一个事务里完成。
 */
export async function mergeAccounts({ fromUserId, toUserId }) {
  if (!fromUserId || !toUserId || fromUserId === toUserId) {
    const err = new Error('不能合并同一个账号');
    err.status = 400;
    throw err;
  }

  return transaction(async (conn) => {
    const [rows] = await conn.execute('SELECT * FROM users WHERE id IN (?, ?) FOR UPDATE', [fromUserId, toUserId]);
    const fromRow = rows.find((r) => r.id === fromUserId);
    const toRow = rows.find((r) => r.id === toUserId);
    if (!fromRow || !toRow) {
      const err = new Error('待合并的账号不存在');
      err.status = 404;
      throw err;
    }
    const fromUser = userFromRow(fromRow);
    const toUser = userFromRow(toRow);

    const mergedFavorites = uniq([...(toUser.favorites || []), ...(fromUser.favorites || [])]);
    const mergedFollowing = uniq([...(toUser.following || []), ...(fromUser.following || [])]).filter(
      (id) => id !== toUserId && id !== fromUserId,
    );

    // 1) 其他人关注了手机号账号的 → 改为关注邮箱账号（同时去重）
    const [followRows] = await conn.execute('SELECT id, following FROM users');
    for (const row of followRows) {
      if (row.id === fromUserId || row.id === toUserId) continue;
      const list = fromJson(row.following, []);
      if (!Array.isArray(list) || !list.includes(fromUserId)) continue;
      const next = uniq(list.map((id) => (id === fromUserId ? toUserId : id)));
      await conn.execute('UPDATE users SET following=? WHERE id=?', [toJson(next, '[]'), row.id]);
    }

    // 2) 消息：已读列表里的手机号账号 id 替换为邮箱账号 id；发送者改为邮箱账号
    const [readRows] = await conn.execute(
      'SELECT seq, read_by FROM messages WHERE JSON_CONTAINS(read_by, JSON_QUOTE(?))',
      [fromUserId],
    );
    for (const row of readRows) {
      const next = uniq(fromJson(row.read_by, []).map((id) => (id === fromUserId ? toUserId : id)));
      await conn.execute('UPDATE messages SET read_by=? WHERE seq=?', [toJson(next, '[]'), row.seq]);
    }
    await conn.execute('UPDATE messages SET sender_id=? WHERE sender_id=?', [toUserId, fromUserId]);

    // 3) 会话：同一对方存在两个会话时合并消息；只有手机号账号的会话改挂到邮箱账号
    const [convs] = await conn.execute(
      'SELECT * FROM conversations WHERE member_a IN (?, ?) OR member_b IN (?, ?)',
      [fromUserId, toUserId, fromUserId, toUserId],
    );
    const oldByOther = new Map();
    for (const c of convs) {
      if (c.member_a === toUserId || c.member_b === toUserId) {
        const other = c.member_a === toUserId ? c.member_b : c.member_a;
        if (other !== fromUserId) oldByOther.set(other, c);
      }
    }
    for (const c of convs) {
      if (c.member_a !== fromUserId && c.member_b !== fromUserId) continue;
      const other = c.member_a === fromUserId ? c.member_b : c.member_a;
      if (other === toUserId) {
        // 手机号账号与邮箱账号彼此之间的会话：合并后无意义，直接清理
        await conn.execute('DELETE FROM messages WHERE conversation_id=?', [c.id]);
        await conn.execute('DELETE FROM conversations WHERE id=?', [c.id]);
        continue;
      }
      const oldConv = oldByOther.get(other);
      if (oldConv) {
        await conn.execute('UPDATE messages SET conversation_id=? WHERE conversation_id=?', [oldConv.id, c.id]);
        await conn.execute('DELETE FROM conversations WHERE id=?', [c.id]);
      } else {
        const [a, b] = other < toUserId ? [other, toUserId] : [toUserId, other];
        await conn.execute('UPDATE conversations SET member_a=?, member_b=? WHERE id=?', [a, b, c.id]);
      }
    }

    // 4) 攻略作者：改为邮箱账号；资料（昵称/头像/头像色/简介）沿用当前手机号账号的
    const profile = {
      name: fromUser.name || toUser.name || '',
      avatarColor: fromUser.avatarColor || toUser.avatarColor || '#ff2b4e',
      avatar: fromUser.avatar ?? toUser.avatar ?? null,
      bio: fromUser.bio || toUser.bio || '',
    };
    await conn.execute('UPDATE guides SET author_id=? WHERE author_id=?', [toUserId, fromUserId]);
    const author = { id: toUserId, ...profile };
    await conn.execute('UPDATE guides SET author=? WHERE author_id=?', [toJson(author, '{}'), toUserId]);

    // 5) 评论 / AI 对话 / 行为埋点 / 景点标记
    await conn.execute('UPDATE comments SET user_id=? WHERE user_id=?', [toUserId, fromUserId]);
    await conn.execute('UPDATE comments SET reply_to_user_id=? WHERE reply_to_user_id=?', [toUserId, fromUserId]);
    await conn.execute('UPDATE ai_chats SET user_id=? WHERE user_id=?', [toUserId, fromUserId]);
    await conn.execute('UPDATE user_events SET user_id=? WHERE user_id=?', [toUserId, fromUserId]);
    await conn.execute(
      `DELETE fm FROM user_attraction_marks fm
       JOIN user_attraction_marks tm ON tm.attraction_id = fm.attraction_id AND tm.user_id = ?
       WHERE fm.user_id = ?`,
      [toUserId, fromUserId],
    );
    await conn.execute('UPDATE user_attraction_marks SET user_id=? WHERE user_id=?', [toUserId, fromUserId]);

    // 6) 先删除临时手机号账号（释放 phone 唯一索引）及其会话，再给邮箱账号回绑手机号，
    //    合并收藏/关注，并把昵称、头像、头像色、简介沿用为当前手机号账号的资料
    await conn.execute('DELETE FROM sessions WHERE user_id=?', [fromUserId]);
    await conn.execute('DELETE FROM users WHERE id=?', [fromUserId]);
    await conn.execute(
      'UPDATE users SET phone=?, favorites=?, following=?, name=?, avatar_color=?, avatar=?, bio=? WHERE id=?',
      [
        fromUser.phone || toUser.phone || null,
        toJson(mergedFavorites, '[]'),
        toJson(mergedFollowing, '[]'),
        profile.name,
        profile.avatarColor,
        profile.avatar,
        profile.bio,
        toUserId,
      ],
    );

    const [finalRows] = await conn.execute('SELECT * FROM users WHERE id=? LIMIT 1', [toUserId]);
    return userFromRow(finalRows[0]);
  });
}

/** 合并后刷新一下目标账号的手机号/邮箱占用情况（供路由做预检查） */
export async function getAccountRow(id) {
  const rows = await query('SELECT * FROM users WHERE id=? LIMIT 1', [id]);
  return userFromRow(rows[0]);
}
