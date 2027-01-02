/**
 * 角标水印平台策略。
 *
 * 0805 产品决策（CEO）：封装侧用户唯一的选择是「要不要结尾联系方式帧」。
 * 画面角落的 logo 水印（左/右上角印法）平台管线一律停用。
 *
 * 「暂时」性质的决策：实现全部保留，回摆只需把这里翻回 true；
 * 品牌封装接口显式要的角标（includeLogo，applyBrandOverlay 直调）不受此开关约束。
 */
export const CORNER_LOGO_WATERMARK_ENABLED: boolean = false;
