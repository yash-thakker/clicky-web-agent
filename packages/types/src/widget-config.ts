export interface WidgetConfig {
  /** Greeting message shown when the widget opens */
  greeting: string;
  /** Widget position on the page */
  position: "bottom-right" | "bottom-left";
  /** Title shown in the panel header */
  title: string;
}
