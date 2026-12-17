const BasePage = require('./BasePage');

class ProfilePage extends BasePage {
  async waitLoaded() {
    await this.waitForText('Profile', 15000);
  }

  async scrollToRecentActivity() {
    await this.scrollToText('Recent Activity');
  }

  async tapLogout() {
    await this.scrollAndTapText('Logout');
  }

  async goBack() {
    await this.tapContentDesc('Back');
  }
}

module.exports = ProfilePage;
