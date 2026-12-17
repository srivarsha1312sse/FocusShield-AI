const BasePage = require('./BasePage');

class AICoachPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('AI Productivity Coach', 15000);
  }

  async sendMessage(prompt) {
    await this.waitLoaded();
    const fields = await this.getAllEditTexts();
    await fields[0].setValue(prompt);
    try {
      await this.driver.hideKeyboard();
    } catch {}
    await this.tapContentDesc('Send');
  }

  async goBack() {
    await this.tapContentDesc('Back');
  }
}

module.exports = AICoachPage;
