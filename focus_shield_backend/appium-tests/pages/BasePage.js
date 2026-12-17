class BasePage {
  constructor(driver) {
    this.driver = driver;
  }

  byText(text) {
    return this.driver.$(`android=new UiSelector().text("${text}")`);
  }

  byTextContains(part) {
    return this.driver.$(`android=new UiSelector().textContains("${part}")`);
  }

  byContentDesc(desc) {
    return this.driver.$(`~${desc}`);
  }

  async waitForText(text, timeout = 15000) {
    const el = this.byText(text);
    await el.waitForDisplayed({ timeout });
    return el;
  }

  async waitForTextContains(part, timeout = 15000) {
    const el = this.byTextContains(part);
    await el.waitForDisplayed({ timeout });
    return el;
  }

  async tapText(text, timeout = 15000) {
    const el = await this.waitForText(text, timeout);
    await el.click();
  }

  async tapContentDesc(desc, timeout = 15000) {
    const el = this.byContentDesc(desc);
    await el.waitForDisplayed({ timeout });
    await el.click();
  }

  async scrollToText(text) {
    return this.driver.$(
      `android=new UiScrollable(new UiSelector().scrollable(true)).scrollTextIntoView("${text}")`
    );
  }

  async scrollAndTapText(text) {
    const el = await this.scrollToText(text);
    await el.click();
  }

  async getAllEditTexts(timeout = 15000) {
    await this.driver.$('//android.widget.EditText').waitForDisplayed({ timeout });
    return this.driver.$$('//android.widget.EditText');
  }

  async getAllVisibleTexts() {
    const els = await this.driver.$$('//android.widget.TextView');
    const out = [];
    for (const el of els) {
      try {
        out.push(await el.getText());
      } catch {
        // Ignore stale text elements during Compose animations
      }
    }
    return out;
  }
}

module.exports = BasePage;
