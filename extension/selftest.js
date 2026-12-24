// 适配器逻辑的离线自检：node extension/selftest.js
const {
  findObjectsByKeyValue,
  findObjectByCoverKey,
  findObjectByTitle,
  findCoverUrl,
  coverKeyFromUrl,
  extractPrompt,
  findVideoUrl,
  findDuration,
  findAspectRatio,
  numberToRatio,
  idFromDetailHref,
  adapters,
} = require('./adapters.js');
const assert = require('node:assert');

// 链接 → 作品 ID：兼容旧 /detail/ 与新 /ai-tool/work-detail/，排除 activity-detail
assert.equal(idFromDetailHref('/detail/abc123456'), 'abc123456');
assert.equal(idFromDetailHref('/ai-tool/work-detail/7678545402018237705?workDetailType=Image&itemType=9'), '7678545402018237705');
assert.equal(idFromDetailHref('/ai-tool/work-detail/7699409673690320152?workDetailType=ShowcaseVideo&itemType=210'), '7699409673690320152');
assert.equal(idFromDetailHref('/ai-tool/activity-detail/2026-806-dreamina-weekly-challenge'), null);

const apiResponse = {
  data: {
    work_list: [
      {
        draft_id: 'A1',
        draft_content: JSON.stringify({ prompt: '一只戴眼镜的橘猫，水彩风格', negative_prompt: '模糊' }),
        model_name: '图片 3.0',
        user: { nickname: '小明' },
      },
      { item_id: 'A2', prompt: '赛博朋克城市夜景' },
      { id: 'A3', description: '没有 prompt 字段时退到 description' },
      {
        draft_id: 'V1',
        prompt: '海边日落延时',
        model_name: '视频 V8.2',
        ratio: '16:9',
        duration: 7500,
        has_audio: true,
        video: { play_url: 'https://cdn.example.com/video/abc.mp4?x=1', cover: 'https://cdn.example.com/cover.jpg' },
      },
    ],
  },
};

const byId = (id) => findObjectsByKeyValue(apiResponse, ['draft_id', 'item_id', 'id'], id)[0];
const PK = ['prompt', 'text', 'description'];

assert.equal(extractPrompt(byId('A1'), PK), '一只戴眼镜的橘猫，水彩风格');
assert.equal(extractPrompt(byId('A2'), PK), '赛博朋克城市夜景');
assert.equal(extractPrompt(byId('A3'), PK), '没有 prompt 字段时退到 description');
assert.equal(findObjectsByKeyValue(apiResponse, ['draft_id'], 'ZZZ').length, 0);

const v = byId('V1');
assert.equal(findVideoUrl(v), 'https://cdn.example.com/video/abc.mp4?x=1');
assert.equal(findDuration(v), 7.5);
assert.equal(findAspectRatio(v), '16:9');
assert.equal(numberToRatio(9 / 16), '9:16');
assert.equal(numberToRatio(1.78), '16:9');
assert.equal(numberToRatio(0.7), '0.7');

// 视频地址不应误取封面
assert.equal(findVideoUrl({ video: { cover: 'https://cdn.example.com/c.webp', url: 'https://x/v.mp4' } }), 'https://x/v.mp4');
// 时长：毫秒→秒，纯数字字符串
assert.equal(findDuration({ duration: '12000' }), 12);

// ---------- 即梦探索页：新版卡片没有链接/ID，靠封面图哈希反查接口缓存 ----------
// 真实封面地址形态（灵感瀑布流 img.cover-Y4SM6f）
const coverUrl = 'https://p26-dreamina-sign.byteimg.com/tos-cn-i-tb4s082cfz/acdf75c30c1f4c9bac87310dd1f77fa9~tplv-tb4s082cfz-aigc_resize_loss:480:480.webp?lk3s=4fa96020&x-expires=1800144000&x-signature=t2gv';
assert.equal(coverKeyFromUrl(coverUrl), 'acdf75c30c1f4c9bac87310dd1f77fa9');
assert.equal(coverKeyFromUrl('https://p9-passport.byteacctimg.com/img/user-avatar/8831856fa5ce3d7529274785ec05452c~300x300.image'), null);
assert.equal(coverKeyFromUrl(''), null);

// 真实详情数据结构（/mweb/v1/... 作品对象，从即梦 work-detail 页面 _ROUTER_DATA 抄下来的字段名）
const workItem = {
  id: '7718349345434635544',
  effectType: 9,
  commonAttr: {
    id: '7718349345434635544',
    title: '国风海报设计',
    coverUrl,
    coverUri: 'tos-cn-i-tb4s082cfz/acdf75c30c1f4c9bac87310dd1f77fa9',
    aspectRatio: 0.5625,
  },
  author: { name: '海绵宝宝0830', uid: '674428967985975', description: '作者简介：欢迎关注我的主页' },
  statistic: { favoriteNum: 19 },
  aigcImageParams: {
    text2videoParams: null,
    text2imageParams: { prompt: '空间自上而下铺满书法与千里江山图宋画长卷轴', modelConfig: { modelName: 'Seedream 4.7' } },
  },
  text2imageParams: { prompt: '空间自上而下铺满书法与千里江山图宋画长卷轴', userNegativePrompt: '', imageRatio: 5 },
  modelInfo: { modelName: 'Seedream 4.7' },
  image: { format: 'png' },
};
const feedResponse = { ret: '0', data: { item_list: [workItem] } };
const SEARCH_KEYS = ['draft_id', 'item_id', 'work_id', 'aigc_draft_id', 'draftId', 'id'];
const PK2 = ['prompt', 'text', 'description', 'prompt_text', 'input'];

const hitByCover = findObjectByCoverKey(feedResponse, 'acdf75c30c1f4c9bac87310dd1f77fa9', PK2);
assert.ok(hitByCover, '按封面哈希应能找到作品对象');
assert.equal(hitByCover.id, '7718349345434635544');
assert.equal(findObjectByCoverKey(feedResponse, '00000000000000000000000000000000', PK2), null);

// 标题匹配（DOM 里标题可能被截断）
assert.equal(findObjectByTitle(feedResponse, '国风海报设计', PK2).id, '7718349345434635544');
assert.equal(findObjectByTitle(feedResponse, '国风海报', PK2).id, '7718349345434635544');
assert.equal(findObjectByTitle(feedResponse, '完全不存在的标题', PK2), null);
assert.equal(findCoverUrl(workItem), coverUrl);

const jimeng = adapters.find((a) => a.id === 'jimeng');
assert.ok(jimeng, '应注册即梦适配器');

// 封面卡片：externalId 是合成的 img:<hash>，不能拿去按 id 查，要走 coverKey 匹配
const metaByCover = jimeng.findMeta([feedResponse], { externalId: 'img:acdf75c30c1f4c9bac87310dd1f77fa9', coverKey: 'acdf75c30c1f4c9bac87310dd1f77fa9' });
assert.ok(metaByCover, '按封面哈希应查到 meta');
assert.equal(metaByCover.prompt, '空间自上而下铺满书法与千里江山图宋画长卷轴');
assert.equal(metaByCover.title, '国风海报设计');
assert.equal(metaByCover.author, '海绵宝宝0830');
assert.equal(metaByCover.model, 'Seedream 4.7');
assert.equal(metaByCover.aspectRatio, '9:16');
assert.equal(metaByCover.coverUrl, coverUrl);

// 视频卡片：封面没加载出来，只有标题
const videoItem = {
  id: '7679126010058755352',
  commonAttr: { title: '获奖作品《背影》', coverUrl },
  author: { name: '不加班艺术中心' },
  aigcVideoParams: {
    text2videoParams: {
      prompt: '海边日落延时，镜头缓慢推进',
      duration: 7500,
      has_audio: true,
      video: { play_url: 'https://cdn.example.com/video/abc.mp4', cover: 'https://cdn.example.com/cover.jpg' },
      ratio: '16:9',
    },
  },
};
const videoResponse = { data: { list: [videoItem] } };
const metaByTitle = jimeng.findMeta([videoResponse], { externalId: 'title:获奖作品《背影》', title: '获奖作品《背影》' });
assert.ok(metaByTitle, '按标题应查到视频 meta');
assert.equal(metaByTitle.prompt, '海边日落延时，镜头缓慢推进');
assert.equal(metaByTitle.author, '不加班艺术中心');
assert.equal(metaByTitle.videoUrl, 'https://cdn.example.com/video/abc.mp4');
assert.equal(metaByTitle.duration, 7.5);
assert.equal(metaByTitle.aspectRatio, '16:9');
assert.equal(metaByTitle.hasAudio, true);

// 旧路径：真实作品 ID 仍可直接按 id 匹配（详情弹窗按钮用）
const metaById = jimeng.findMeta([feedResponse], { externalId: '7718349345434635544' });
assert.ok(metaById, '按外部 ID 应查到 meta');
assert.equal(metaById.prompt, '空间自上而下铺满书法与千里江山图宋画长卷轴');

// 取不到时返回 null（调用方会弹出手动粘贴框）
assert.equal(jimeng.findMeta([feedResponse], { externalId: 'img:ffffffffffffffffffffffffffffffff', coverKey: 'ffffffffffffffffffffffffffffffff' }), null);

// 接口缓存里只有封面和 ID、没有提示词时：能按封面哈希 / 标题找到作品 ID，再用详情页兜底
const bareFeed = { data: { item_list: [{ id: '7718349345434635544', commonAttr: { coverUrl }, author: { name: '海绵宝宝0830' } }] } };
assert.equal(jimeng.findIdByCoverKey([bareFeed], 'acdf75c30c1f4c9bac87310dd1f77fa9'), '7718349345434635544');
assert.equal(jimeng.findIdByCoverKey([bareFeed], 'ffffffffffffffffffffffffffffffff'), null);
assert.equal(jimeng.findIdByTitle([bareFeed], '国风海报设计'), null);

// 详情页 SSR 的 workDetail.value 直接转 meta（字段见真实抓包）
const detailMeta = jimeng.metaFromObject(workItem);
assert.equal(detailMeta.prompt, '空间自上而下铺满书法与千里江山图宋画长卷轴');
assert.equal(detailMeta.title, '国风海报设计');
assert.equal(detailMeta.author, '海绵宝宝0830');
assert.equal(detailMeta.model, 'Seedream 4.7');
assert.equal(detailMeta.aspectRatio, '9:16');
assert.equal(detailMeta.coverUrl, coverUrl);
assert.equal(jimeng.metaFromObject({ foo: 'bar' }), null);

// 作者简介（author.description）不能抢在真正的 prompt 前面被当成提示词
const withBio = {
  id: '7721938361929403673',
  commonAttr: { id: '7721938361929403673', title: '法式复古花房油画写真', coverUrl, aspectRatio: 0.5625 },
  author: { name: '自由之心', description: '谢谢关注，图片区以人像写真为主' },
  aigcImageParams: { text2imageParams: { prompt: '复古欧式室内，窗边原木钢琴', modelConfig: { modelName: 'Seedream 5.0 Flash' } } },
};
const bioMeta = jimeng.metaFromObject(withBio);
assert.equal(bioMeta.prompt, '复古欧式室内，窗边原木钢琴');
assert.equal(bioMeta.title, '法式复古花房油画写真');

console.log('adapters selftest: all passed');
