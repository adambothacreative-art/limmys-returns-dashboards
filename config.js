// Public settings. Neither value is a secret: the client ID only names the app, and the Sheet is
// private, so only signed-in people it is shared with can read it.
window.DASH_CONFIG = {
  CLIENT_ID: "PASTE_CLIENT_ID.apps.googleusercontent.com",
  SHEET_ID: "16eYFvgMGqIwE5xQSvnjD6GjCdDmKQdkbEf4u7W8n-GE",
  SCOPE: "https://www.googleapis.com/auth/spreadsheets.readonly",
  TABS: ["Analysis", "Dash_Orders_Daily", "Dash_Lines_Daily", "Dash_Thumbs", "Returns_Units_Coded", "Return_Reasons_12m",
         "Returns_SKU_12m", "Comment_Themes", "Themes_YoY", "Size_Direction", "MultiSize_Kept_Refunded", "Order_Baskets",
         "Region_Summary", "Seasonality", "OffAmazon_Returns", "Competitor_Reviews", "Reviews_Own", "Chart_Change_Windows", "Dash_Text"]
};
