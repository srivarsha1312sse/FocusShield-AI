const BasePage = require('./BasePage');

class FocusTimerPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('Smart Focus Mode', 15000);
  }

  async selectDuration(minutes = 25) {
    await this.scrollAndTapText(`${minutes} minutes`);
  }

  async tapPlayOrPause() {
    await this.tapContentDesc('Play/Pause');
  }

  async tapStop() {
    await this.tapContentDesc('Stop');
  }

  async dismissBlockerDialogIfShown(startWithoutBlocker = true) {
    const dialogTitle = this.byText('App Blocker Setup');
    try {
      await dialogTitle.waitForDisplayed({ timeout: 3000 });
      await this.tapText(startWithoutBlocker ? 'Start without Blocker' : 'Open Settings');
      return true;
    } catch {
      return false;
    }
  }

  async getDisplayedClockText() {
    const texts = await this.getAllVisibleTexts();
    return texts.find((t) => /^\d+:\d{2}$/.test(t)) || '';
  }

  async goBack() {
    await this.tapContentDesc('Back');
  }
}

module.exports = FocusTimerPage;
