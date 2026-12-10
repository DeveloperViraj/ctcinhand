package com.ctcsalarycalculator.engine;

/**
 * Everything the calculator needs about one offer. Amounts are rupees a year unless named monthly.
 *
 * @param ctc annual cost to company, as written on the offer letter
 * @param joiningBonus a one-time bonus included in {@code ctc}; it is taken out first, so every
 *     figure is for the recurring CTC
 * @param basic basic + DA, as a percentage of CTC or rupees
 * @param hra HRA, as a percentage of basic or rupees
 * @param lta leave travel allowance, as a percentage of basic or rupees
 * @param variable variable pay, as a percentage of CTC or rupees
 * @param employerNps employer NPS contribution, as a percentage of basic or rupees
 * @param specialAllowance a percentage of CTC or rupees, or null to absorb the remaining CTC
 * @param specialAllowanceAsWages opt into the statute's literal reading, where general allowances
 *     are wages in full
 * @param yearsOfService service length for the gratuity projection, in years
 * @param disabled raises the ESI wage ceiling to Rs 25,000
 * @param ptOverrideMonthly replaces the calculated professional tax, or null
 */
public record CalculatorInput(
    double ctc,
    double joiningBonus,
    ComponentValue basic,
    ComponentValue hra,
    ComponentValue lta,
    ComponentValue variable,
    ComponentValue employerNps,
    ComponentValue specialAllowance,
    PfMode pfMode,
    boolean employerPfInCtc,
    boolean employerEsiInCtc,
    boolean gratuityInCtc,
    boolean specialAllowanceAsWages,
    int age,
    boolean resident,
    EmployerType employerType,
    EmploymentType employmentType,
    double yearsOfService,
    boolean disabled,
    String stateCode,
    String city,
    double monthlyRent,
    PtCategory ptCategory,
    Double ptOverrideMonthly,
    Deductions.Inputs deductions) {

  /**
   * Quick-mode defaults, the same as the website's: Basic at half of CTC (which satisfies the
   * Labour Code wage test on its own), PF capped at the statutory ceiling, and gratuity and employer
   * PF inside CTC.
   */
  public static final CalculatorInput DEFAULT = builder().build();

  public static Builder builder() {
    return new Builder();
  }

  public Builder toBuilder() {
    return new Builder(this);
  }

  /** Starts from {@link #DEFAULT}; set only what differs. */
  public static final class Builder {
    private double ctc = 12_00_000;
    private double joiningBonus = 0;
    private ComponentValue basic = ComponentValue.percent(50);
    private ComponentValue hra = ComponentValue.percent(50);
    private ComponentValue lta = ComponentValue.percent(0);
    private ComponentValue variable = ComponentValue.percent(0);
    private ComponentValue employerNps = ComponentValue.percent(0);
    private ComponentValue specialAllowance = null;
    private PfMode pfMode = PfMode.CEILING;
    private boolean employerPfInCtc = true;
    private boolean employerEsiInCtc = true;
    private boolean gratuityInCtc = true;
    private boolean specialAllowanceAsWages = false;
    private int age = 30;
    private boolean resident = true;
    private EmployerType employerType = EmployerType.OTHER;
    private EmploymentType employmentType = EmploymentType.PERMANENT;
    private double yearsOfService = 5;
    private boolean disabled = false;
    private String stateCode = "KA";
    private String city = "Bengaluru";
    private double monthlyRent = 0;
    private PtCategory ptCategory = PtCategory.MEN;
    private Double ptOverrideMonthly = null;
    private Deductions.Inputs deductions = Deductions.Inputs.NONE;

    private Builder() {}

    private Builder(CalculatorInput i) {
      ctc = i.ctc;
      joiningBonus = i.joiningBonus;
      basic = i.basic;
      hra = i.hra;
      lta = i.lta;
      variable = i.variable;
      employerNps = i.employerNps;
      specialAllowance = i.specialAllowance;
      pfMode = i.pfMode;
      employerPfInCtc = i.employerPfInCtc;
      employerEsiInCtc = i.employerEsiInCtc;
      gratuityInCtc = i.gratuityInCtc;
      specialAllowanceAsWages = i.specialAllowanceAsWages;
      age = i.age;
      resident = i.resident;
      employerType = i.employerType;
      employmentType = i.employmentType;
      yearsOfService = i.yearsOfService;
      disabled = i.disabled;
      stateCode = i.stateCode;
      city = i.city;
      monthlyRent = i.monthlyRent;
      ptCategory = i.ptCategory;
      ptOverrideMonthly = i.ptOverrideMonthly;
      deductions = i.deductions;
    }

    public Builder ctc(double value) {
      ctc = value;
      return this;
    }

    public Builder joiningBonus(double value) {
      joiningBonus = value;
      return this;
    }

    public Builder basic(ComponentValue value) {
      basic = value;
      return this;
    }

    public Builder hra(ComponentValue value) {
      hra = value;
      return this;
    }

    public Builder lta(ComponentValue value) {
      lta = value;
      return this;
    }

    public Builder variable(ComponentValue value) {
      variable = value;
      return this;
    }

    public Builder employerNps(ComponentValue value) {
      employerNps = value;
      return this;
    }

    /** Null makes special allowance absorb whatever CTC remains. */
    public Builder specialAllowance(ComponentValue value) {
      specialAllowance = value;
      return this;
    }

    public Builder pfMode(PfMode value) {
      pfMode = value;
      return this;
    }

    public Builder employerPfInCtc(boolean value) {
      employerPfInCtc = value;
      return this;
    }

    public Builder employerEsiInCtc(boolean value) {
      employerEsiInCtc = value;
      return this;
    }

    public Builder gratuityInCtc(boolean value) {
      gratuityInCtc = value;
      return this;
    }

    public Builder specialAllowanceAsWages(boolean value) {
      specialAllowanceAsWages = value;
      return this;
    }

    public Builder age(int value) {
      age = value;
      return this;
    }

    public Builder resident(boolean value) {
      resident = value;
      return this;
    }

    public Builder employerType(EmployerType value) {
      employerType = value;
      return this;
    }

    public Builder employmentType(EmploymentType value) {
      employmentType = value;
      return this;
    }

    public Builder yearsOfService(double value) {
      yearsOfService = value;
      return this;
    }

    public Builder disabled(boolean value) {
      disabled = value;
      return this;
    }

    public Builder stateCode(String value) {
      stateCode = value;
      return this;
    }

    public Builder city(String value) {
      city = value;
      return this;
    }

    public Builder monthlyRent(double value) {
      monthlyRent = value;
      return this;
    }

    public Builder ptCategory(PtCategory value) {
      ptCategory = value;
      return this;
    }

    public Builder ptOverrideMonthly(Double value) {
      ptOverrideMonthly = value;
      return this;
    }

    public Builder deductions(Deductions.Inputs value) {
      deductions = value;
      return this;
    }

    public CalculatorInput build() {
      return new CalculatorInput(
          ctc,
          joiningBonus,
          basic,
          hra,
          lta,
          variable,
          employerNps,
          specialAllowance,
          pfMode,
          employerPfInCtc,
          employerEsiInCtc,
          gratuityInCtc,
          specialAllowanceAsWages,
          age,
          resident,
          employerType,
          employmentType,
          yearsOfService,
          disabled,
          stateCode,
          city,
          monthlyRent,
          ptCategory,
          ptOverrideMonthly,
          deductions);
    }
  }
}
