/**
 * 景点 city -> 地级行政区（地级市 / 自治州 / 地区 / 盟）映射。
 *
 * 高德返回的 cityname 绝大多数本来就是地级行政区；但省直辖县级单位
 * （湖北仙桃/潜江/天门/神农架、海南琼海/文昌等县市、河南济源、
 * 新疆兵团市、台湾省辖县市）会直接返回县级名称，
 * 统一归入「省直辖县级行政区划」这一虚拟地级分组，方便按 省 → 地级市 展示。
 */
export const PROVINCE_DIRECT_LABEL = '省直辖县级行政区划';

export const PROVINCE_DIRECT = {
  湖北省: ['仙桃市', '潜江市', '天门市', '神农架林区'],
  河南省: ['济源市'],
  海南省: [
    '琼海市', '文昌市', '万宁市', '东方市', '五指山市',
    '定安县', '屯昌县', '澄迈县', '临高县',
    '白沙黎族自治县', '昌江黎族自治县', '乐东黎族自治县',
    '陵水黎族自治县', '保亭黎族苗族自治县', '琼中黎族苗族自治县',
  ],
  新疆维吾尔自治区: [
    '石河子市', '阿拉尔市', '图木舒克市', '五家渠市', '北屯市', '铁门关市',
    '双河市', '可克达拉市', '昆玉市', '胡杨河市', '新星市', '白杨市',
  ],
  台湾省: [
    '基隆市', '新竹市', '嘉义市',
    '台东县', '屏东县', '宜兰县', '嘉义县', '南投县', '彰化县', '云林县',
    '新竹县', '澎湖县', '苗栗县', '花莲县',
  ],
};

/** 某个省 / 自治区下所有省直辖县级单位 */
export function directCitiesOf(province) {
  return PROVINCE_DIRECT[String(province || '').trim()] || [];
}

/** 全国所有省直辖县级单位 */
export function allDirectCities() {
  return Object.values(PROVINCE_DIRECT).flat();
}

export function isProvinceDirectLabel(name) {
  return String(name || '').trim() === PROVINCE_DIRECT_LABEL;
}

/** 原始 city 字段 -> 地级分组名 */
export function prefectureOf(province, city) {
  const p = String(province || '').trim();
  const c = String(city || '').trim() || p;
  if (directCitiesOf(p).includes(c)) return PROVINCE_DIRECT_LABEL;
  return c;
}
