import { fireEvent, render, screen } from '@testing-library/react';
import StreamTemplatePicker from '../StreamTemplatePicker';
import { getSavedTemplates } from '@/src/lib/streamTemplates';

const STORAGE_KEY = 'sorostream_templates';

function renderPicker() {
  return render(
    <StreamTemplatePicker
      onSelect={vi.fn()}
      currentDuration={7 * 86400}
      currentAmount="100"
      currentRecipient="GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"
    />,
  );
}

describe('StreamTemplatePicker duplicate names', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('warns before replacing a saved template with the same name', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'tpl_existing',
          label: 'Custom payroll',
          description: 'Old settings',
          days: 1,
          hours: 0,
          minutes: 0,
        },
      ]),
    );

    renderPicker();
    fireEvent.click(screen.getByRole('button', { name: /save as template/i }));
    fireEvent.change(screen.getByPlaceholderText(/template name/i), {
      target: { value: '  custom PAYROLL  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Template' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/already exists/i);
    expect(getSavedTemplates()).toHaveLength(1);
    expect(getSavedTemplates()[0]).toMatchObject({
      id: 'tpl_existing',
      description: 'Old settings',
      days: 1,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

    expect(screen.queryByPlaceholderText(/template name/i)).not.toBeInTheDocument();
    expect(getSavedTemplates()).toHaveLength(1);
    expect(getSavedTemplates()[0]).toMatchObject({
      id: 'tpl_existing',
      label: 'custom PAYROLL',
      description: 'custom PAYROLL',
      days: 7,
      suggestedAmount: '100',
    });
  });

  it('keeps the existing template when the duplicate warning is cancelled', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'tpl_existing',
          label: 'Custom payroll',
          description: 'Old settings',
          days: 1,
          hours: 0,
          minutes: 0,
        },
      ]),
    );

    renderPicker();
    fireEvent.click(screen.getByRole('button', { name: /save as template/i }));
    fireEvent.change(screen.getByPlaceholderText(/template name/i), {
      target: { value: 'Custom payroll' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Template' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep existing' }));

    expect(screen.getByRole('button', { name: 'Save Template' })).toBeInTheDocument();
    expect(getSavedTemplates()[0]).toMatchObject({
      id: 'tpl_existing',
      description: 'Old settings',
      days: 1,
    });
  });
});
