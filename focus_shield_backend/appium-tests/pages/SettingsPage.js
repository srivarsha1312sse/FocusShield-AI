const BasePage = require('./BasePage');

class SettingsPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('Settings', 15000);
  }

  async openAppRules() {
    await this.scrollAndTapText('App Rules & Limits');
  }

  async tapSignOut() {
    await this.scrollAndTapText('Sign Out');
  }

  async goBack() {
    await this.tapContentDesc('Back');
  }
}

module.exports = SettingsPage;
