const BasePage = require('./BasePage');

class AppRulesPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('App Limits', 15000);
  }

  async addRuleForApp(appNameSearch) {
    await this.tapContentDesc('Add Rule');
    await this.waitForText('Select App', 15000);
    const fields = await this.getAllEditTexts(30000);
    await fields[0].setValue(appNameSearch);
    try {
      await this.driver.hideKeyboard();
    } catch {}
    await this.waitForTextContains(appNameSearch, 10000);
    const matches = await this.driver.$$(`android=new UiSelector().textContains("${appNameSearch}")`);
    // Index 0 may be the EditText query itself if it echoes text; click last matching TextView item
    await matches[matches.length - 1].click();
    await this.waitForText('Set Daily Limit', 10000);
    await this.tapText('Save Rule');
  }

  async deleteFirstRule() {
    await this.tapContentDesc('Delete');
  }

  async goBack() {
    await this.tapContentDesc('Back');
  }
}

module.exports = AppRulesPage;
